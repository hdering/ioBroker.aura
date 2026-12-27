import { useState, useEffect } from 'react';
import { Database } from 'lucide-react';
import type { WidgetConfig, ClickAction } from '../../types';
import { useDashboardStore } from '../../store/dashboardStore';
import {
    usePopupConfigStore,
    MAX_POPUP_TRANSPARENCY,
    MAX_POPUP_PADDING,
    pctOrUndefined,
    pxOrUndefined,
    colorOrUndefined,
    type PopupCountdownPosition,
} from '../../store/popupConfigStore';
import { PopupBackgroundField } from '../common/PopupBackgroundField';
import { PopupCountdownSelect } from './PopupCountdownSelect';
import { BackgroundImageField } from './BackgroundImageField';
import { activeBgImage } from '../../utils/backgroundImage';
import { DatapointPicker } from './DatapointPicker';
import { ImagePathHint } from './ImagePathHint';
import { SANDBOX_PRESETS, type SandboxPreset } from '../../utils/iframeSandbox';
import { useT, type TranslationKey } from '../../i18n';

function normalizeAction(action: ClickAction): ClickAction {
    switch (action.kind) {
        case 'popup-dimmer':
            return { kind: 'popup-view', viewId: 'pv-builtin-dimmer' };
        case 'popup-thermostat':
            return { kind: 'popup-view', viewId: 'pv-builtin-thermostat' };
        case 'popup-switch':
            return { kind: 'popup-view', viewId: 'pv-builtin-switch' };
        case 'popup-shutter':
            return { kind: 'popup-view', viewId: 'pv-builtin-shutter' };
        case 'popup-mediaplayer':
            return { kind: 'popup-view', viewId: 'pv-builtin-mediaplayer' };
        default:
            return action;
    }
}

/**
 * Hardcoded fallback action for a widget that has none stored.
 *
 * Used to also map dimmer/thermostat/switch/shutter/mediaplayer onto their
 * built-in popup views. That link was invisible — a widget opened a popup with
 * nothing configured anywhere — so it was turned into a real, editable entry in
 * popupConfigStore.typeDefaults (see ensureBuiltins). Installations that had it
 * keep it; new ones start without a default popup for those types.
 */
export function defaultActionForConfig(config: WidgetConfig): ClickAction | null {
    switch (config.type) {
        case 'slider':
            return { kind: 'popup-widget', widgetId: '' };
        default:
            return null;
    }
}

interface Props {
    config: WidgetConfig;
    onConfigChange: (c: WidgetConfig) => void;
    /** Offer only the popup modes — for callers that have no click to navigate away
     *  from, e.g. the datapoint-driven popup triggers in Admin → Popups. */
    popupOnly?: boolean;
    /** Hide the popup title/size/auto-close block. Used by the per-entry row action,
     *  where those come from the list-wide setting and would be dead controls. */
    hidePopupOptions?: boolean;
    /** Drop the "Aus" mode. For callers that already offer switching off one level
     *  up (the row action modes), where it would be a second way to say the same. */
    hideNone?: boolean;
}

const MODE_GROUPS: { id: 'none' | 'popup' | 'nav'; labelKey: TranslationKey; modes: ClickAction['kind'][] }[] = [
    {
        id: 'none',
        labelKey: 'common.off',
        modes: ['none'],
    },
    {
        id: 'popup',
        labelKey: 'cfg.clickAction.groupPopup',
        modes: ['popup-view', 'popup-dps', 'popup-image', 'popup-iframe', 'popup-json', 'popup-html', 'popup-widget'],
    },
    {
        id: 'nav',
        labelKey: 'cfg.clickAction.groupNav',
        modes: ['link-tab', 'link-external', 'link-widget'],
    },
];

const inputCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
const inputStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};
const labelCls = 'text-[11px] mb-1 block';
const labelStyle: React.CSSProperties = { color: 'var(--text-secondary)' };

function modeLabelKey(kind: ClickAction['kind']): TranslationKey {
    switch (kind) {
        case 'none':
            return 'common.off';
        case 'popup-view':
            return 'carousel.action.popupView';
        case 'popup-image':
            return 'cfg.clickAction.popupImage';
        case 'popup-iframe':
            return 'cfg.clickAction.popupIframe';
        case 'popup-json':
            return 'cfg.clickAction.popupJson';
        case 'popup-html':
            return 'cfg.clickAction.popupHtml';
        case 'popup-widget':
            return 'carousel.action.popupWidget';
        case 'popup-dps':
            return 'cfg.clickAction.popupDps';
        case 'link-tab':
            return 'cfg.clickAction.linkTab';
        case 'link-external':
            return 'cfg.clickAction.linkExternal';
        case 'link-widget':
            return 'cfg.clickAction.linkWidget';
        // legacy kinds (normalized at render time)
        case 'popup-dimmer':
            return 'cfg.clickAction.popupDimmer';
        case 'popup-thermostat':
            return 'cfg.clickAction.popupThermostat';
        case 'popup-switch':
            return 'cfg.clickAction.popupSwitch';
        case 'popup-shutter':
            return 'cfg.clickAction.popupShutter';
        case 'popup-mediaplayer':
            return 'cfg.clickAction.popupMediaplayer';
    }
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
    return (
        <label className="flex items-center gap-2 cursor-pointer select-none">
            <div
                className="relative w-8 h-4 rounded-full transition-colors"
                style={{ background: checked ? 'var(--accent)' : 'var(--app-border)' }}
                onClick={() => onChange(!checked)}
            >
                <div
                    className="absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform shadow"
                    style={{ left: checked ? 'calc(100% - 14px)' : '2px' }}
                />
            </div>
            <span className="text-xs" style={{ color: 'var(--text-primary)' }}>
                {label}
            </span>
        </label>
    );
}

/** Renders the {{token}} placeholders of a translated hint in monospace. */
function withMono(text: string) {
    return text.split(/(\{\{\w+\}\})/).map((part, i) =>
        i % 2 ? (
            <span key={i} className="font-mono">
                {part}
            </span>
        ) : (
            part
        ),
    );
}

/** Placeholders an action URL takes (#1006) — utils/actionUrl. */
function UrlPlaceholderHint() {
    const t = useT();
    return (
        <p className="text-[10px] leading-snug mt-1" style={{ color: 'var(--text-secondary)' }}>
            <code>{'{dp}'}</code> {t('cfg.clickAction.urlHintOwn')} <code>{'{adapter.0.id}'}</code>{' '}
            {t('cfg.clickAction.urlHintOther')} <code>http://</code>
            {t('cfg.clickAction.urlHintAdded')}
        </p>
    );
}

export function ClickActionEditor({ config, onConfigChange, popupOnly, hidePopupOptions, hideNone }: Props) {
    const t = useT();
    const o = config.options ?? {};
    const rawStoredAction = o.clickAction as ClickAction | undefined;
    const storedAction = rawStoredAction ? normalizeAction(rawStoredAction) : undefined;
    const popupTitle = (o.popupTitle as string) ?? '';
    const popupHideTitle = !!o.popupHideTitle;
    const popupWidth = o.popupWidth as number | undefined;
    const popupHeight = o.popupHeight as number | undefined;
    const popupFullscreen = !!o.popupFullscreen;
    const popupHideClose = !!o.popupHideClose;
    const popupAutoCloseSec = o.popupAutoCloseSec as number | undefined;
    const popupAutoCloseCountdown = o.popupAutoCloseCountdown as PopupCountdownPosition | undefined;
    const popupTransparency = o.popupTransparency as number | undefined;
    const popupBackdropDim = o.popupBackdropDim as number | undefined;
    const popupBackground = o.popupBackground as string | undefined;
    const popupPadding = o.popupPadding as number | undefined;

    const layouts = useDashboardStore((s) => s.layouts);

    const [dpPickerTarget, setDpPickerTarget] = useState<
        'image-dp' | 'json-dp' | 'html-dp' | 'thermo-setpoint' | 'thermo-mode' | 'view-dp' | 'dps-dp' | null
    >(null);
    const [widgetSearch, setWidgetSearch] = useState('');

    const setAction = (patch: Partial<ClickAction> & { kind: ClickAction['kind'] }) => {
        onConfigChange({ ...config, options: { ...o, clickAction: patch } });
    };

    // Migrate legacy popup kinds (popup-dimmer → popup-view) once on mount.
    // Built-in defaults are NOT persisted — they're resolved at render/runtime,
    // so "reset to type default" actually clears the stored value.
    useEffect(() => {
        if (rawStoredAction && rawStoredAction !== storedAction) {
            setAction(storedAction!);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const setOpts = (patch: Record<string, unknown>) => {
        onConfigChange({ ...config, options: { ...o, ...patch } });
    };

    const resetToTypeDefault = () => {
        const { clickAction: _removed, ...rest } = o as Record<string, unknown>;
        onConfigChange({ ...config, options: rest });
    };

    const setMode = (kind: ClickAction['kind']) => {
        switch (kind) {
            case 'none':
                setAction({ kind: 'none' });
                break;
            case 'popup-view':
                setAction({ kind: 'popup-view', viewId: '' });
                break;
            case 'popup-image':
                setAction({ kind: 'popup-image' });
                break;
            case 'popup-iframe':
                setAction({ kind: 'popup-iframe', url: '' });
                break;
            case 'popup-json':
                setAction({ kind: 'popup-json' });
                break;
            case 'popup-html':
                setAction({ kind: 'popup-html' });
                break;
            case 'popup-widget':
                setAction({ kind: 'popup-widget' });
                break;
            case 'popup-dps':
                setAction({ kind: 'popup-dps', scope: 'parent' });
                break;
            case 'link-tab': {
                const firstLayout = layouts[0];
                const firstSec = firstLayout?.sections[0];
                setAction({
                    kind: 'link-tab',
                    layoutId: firstLayout?.id ?? '',
                    sectionId: firstSec?.id,
                    tabId: firstSec?.tabs[0]?.id ?? '',
                });
                break;
            }
            case 'link-external':
                setAction({ kind: 'link-external', url: '' });
                break;
            case 'link-widget': {
                const firstLayout = layouts[0];
                const firstSec = firstLayout?.sections[0];
                const firstTab = firstSec?.tabs[0];
                const firstWidget = firstTab?.widgets[0];
                setAction({
                    kind: 'link-widget',
                    layoutId: firstLayout?.id ?? '',
                    sectionId: firstSec?.id,
                    tabId: firstTab?.id ?? '',
                    widgetId: firstWidget?.id ?? '',
                });
                break;
            }
        }
    };

    const popupViews = usePopupConfigStore((s) => s.views);
    const popupTypeDefaults = usePopupConfigStore((s) => s.typeDefaults);

    // Resolution order when no explicit action is stored:
    //   1. Admin-configured type default (dynamic — admin edits propagate live)
    //   2. Hardcoded fallback for the types that still have one (slider)
    //   3. 'none'
    const typeDefaultViewId = !storedAction ? popupTypeDefaults[config.type] : undefined;
    // An explicit empty type default ('— keine View —') means "no popup" and must
    // suppress the hardcoded fallback below.
    const explicitNoView = !storedAction && config.type in popupTypeDefaults && !typeDefaultViewId;
    const builtInDefault =
        !storedAction && !typeDefaultViewId && !explicitNoView ? defaultActionForConfig(config) : null;
    const action: ClickAction = storedAction ??
        (typeDefaultViewId ? { kind: 'popup-view' as const, viewId: typeDefaultViewId } : null) ??
        builtInDefault ?? { kind: 'none' as const };
    const isTypeDefaultActive = !!typeDefaultViewId;
    const hasFallback = !!popupTypeDefaults[config.type] || (!explicitNoView && !!defaultActionForConfig(config));

    const isPopup = action.kind.startsWith('popup-');

    // Layout/Tab/Widget selectors for link modes
    const selLayout = action.kind === 'link-tab' || action.kind === 'link-widget' ? action.layoutId : '';
    const selTab = action.kind === 'link-tab' || action.kind === 'link-widget' ? action.tabId : '';
    const selLayoutObj = layouts.find((l) => l.id === selLayout);
    const multiSection = (selLayoutObj?.sections.length ?? 0) > 1;
    // Flatten tabs across sections, remembering each tab's section for the label + sectionId.
    const tabsForLayout = (selLayoutObj?.sections ?? []).flatMap((sec) =>
        sec.tabs.map((t) => ({ tab: t, sectionId: sec.id, sectionName: sec.name })),
    );
    const widgetsForTab = tabsForLayout.find((x) => x.tab.id === selTab)?.tab.widgets ?? [];

    // All widgets across all layouts (for popup-widget)
    const allWidgets = layouts.flatMap((l) => l.sections.flatMap((s) => s.tabs.flatMap((t) => t.widgets)));

    return (
        <div className="space-y-4">
            {/* Mode dropdown */}
            <div>
                <label className={labelCls} style={labelStyle}>
                    {t('cfg.clickAction.action')}
                </label>
                <select
                    value={action.kind}
                    onChange={(e) => setMode(e.target.value as ClickAction['kind'])}
                    className={inputCls}
                    style={inputStyle}
                >
                    {(popupOnly
                        ? MODE_GROUPS.filter((g) => g.id === 'popup')
                        : hideNone
                          ? MODE_GROUPS.filter((g) => g.id !== 'none')
                          : MODE_GROUPS
                    ).map((g) => (
                        <optgroup key={g.id} label={t(g.labelKey)}>
                            {g.modes.map((m) => (
                                <option key={m} value={m}>
                                    {t(modeLabelKey(m))}
                                </option>
                            ))}
                        </optgroup>
                    ))}
                </select>
                {isTypeDefaultActive && (
                    <p
                        className="text-[11px] mt-1.5 px-2 py-1.5 rounded-lg"
                        style={{
                            background: 'var(--accent)18',
                            color: 'var(--accent)',
                            border: '1px solid var(--accent)44',
                        }}
                    >
                        {t('cfg.clickAction.inherited')}
                    </p>
                )}
                {rawStoredAction && hasFallback && (
                    <button
                        onClick={resetToTypeDefault}
                        className="text-[11px] mt-1.5 w-full px-2 py-1.5 rounded-lg text-left hover:opacity-80 transition-opacity"
                        style={{
                            background: 'var(--app-bg)',
                            color: 'var(--text-secondary)',
                            border: '1px solid var(--app-border)',
                        }}
                    >
                        {t('cfg.clickAction.resetToType')}
                    </button>
                )}
            </div>

            {/* ── Mode-specific fields ── */}

            {action.kind === 'popup-image' && (
                <div className="space-y-3">
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('cfg.clickAction.imageUrl')}
                        </label>
                        <input
                            type="text"
                            value={action.url ?? ''}
                            onChange={(e) => setAction({ ...action, url: e.target.value })}
                            placeholder={t('cfg.clickAction.imageUrlPlaceholder')}
                            className={inputCls}
                            style={inputStyle}
                        />
                    </div>
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('cfg.clickAction.imageDp')}
                        </label>
                        <div className="flex gap-1">
                            <input
                                type="text"
                                value={action.dp ?? ''}
                                onChange={(e) => setAction({ ...action, dp: e.target.value })}
                                placeholder={t('cfg.clickAction.egImageDp')}
                                className={inputCls}
                                style={{ ...inputStyle, flex: 1 }}
                            />
                            <button
                                onClick={() => setDpPickerTarget('image-dp')}
                                className="px-2 rounded-lg"
                                style={{
                                    background: 'var(--app-bg)',
                                    border: '1px solid var(--app-border)',
                                    color: 'var(--text-secondary)',
                                }}
                            >
                                <Database size={13} />
                            </button>
                        </div>
                        <ImagePathHint className="mt-1.5" values={[action.url]} />
                    </div>
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('cfg.clickAction.scaling')}
                        </label>
                        <select
                            value={action.fit ?? 'contain'}
                            onChange={(e) => setAction({ ...action, fit: e.target.value as 'contain' | 'cover' })}
                            className={inputCls}
                            style={inputStyle}
                        >
                            <option value="contain">Contain</option>
                            <option value="cover">Cover</option>
                        </select>
                    </div>
                </div>
            )}

            {action.kind === 'popup-iframe' && (
                <div className="space-y-3">
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            URL
                        </label>
                        <input
                            type="text"
                            value={action.url}
                            onChange={(e) => setAction({ ...action, url: e.target.value })}
                            placeholder={t('cfg.clickAction.urlPlaceholder')}
                            className={inputCls}
                            style={inputStyle}
                        />
                        <UrlPlaceholderHint />
                    </div>
                    {(() => {
                        const preset = (action.sandboxPreset ?? (action.sandbox ? 'extended' : 'off')) as SandboxPreset;
                        const info = SANDBOX_PRESETS.find((p) => p.value === preset) ?? SANDBOX_PRESETS[0];
                        return (
                            <div>
                                <label className={labelCls} style={labelStyle}>
                                    Sandbox
                                </label>
                                <select
                                    value={preset}
                                    onChange={(e) =>
                                        setAction({
                                            ...action,
                                            sandboxPreset: e.target.value as SandboxPreset,
                                            sandbox: undefined,
                                        })
                                    }
                                    className={inputCls}
                                    style={inputStyle}
                                >
                                    {SANDBOX_PRESETS.map((p) => (
                                        <option key={p.value} value={p.value}>
                                            {t(p.labelKey)}
                                        </option>
                                    ))}
                                </select>
                                <p
                                    className="text-[10px] mt-1 leading-tight"
                                    style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                >
                                    {t(info.descriptionKey)}
                                </p>
                                {preset !== 'off' && preset !== 'custom' && info.flags && (
                                    <p
                                        className="text-[10px] mt-0.5 font-mono leading-tight"
                                        style={{ color: 'var(--text-secondary)', opacity: 0.5 }}
                                    >
                                        {info.flags}
                                    </p>
                                )}
                                {preset === 'custom' && (
                                    <input
                                        type="text"
                                        value={action.sandboxCustom ?? ''}
                                        onChange={(e) =>
                                            setAction({ ...action, sandboxCustom: e.target.value || undefined })
                                        }
                                        placeholder="allow-scripts allow-forms"
                                        className={`${inputCls} font-mono mt-1`}
                                        style={inputStyle}
                                    />
                                )}
                            </div>
                        );
                    })()}
                </div>
            )}

            {action.kind === 'popup-json' && (
                <div className="space-y-3">
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('cond.srcDatapoint')}
                        </label>
                        <div className="flex gap-1">
                            <input
                                type="text"
                                value={action.dp ?? ''}
                                onChange={(e) => setAction({ ...action, dp: e.target.value })}
                                placeholder={t('cfg.clickAction.dpOrEmpty')}
                                className={inputCls}
                                style={{ ...inputStyle, flex: 1 }}
                            />
                            <button
                                onClick={() => setDpPickerTarget('json-dp')}
                                className="px-2 rounded-lg"
                                style={{
                                    background: 'var(--app-bg)',
                                    border: '1px solid var(--app-border)',
                                    color: 'var(--text-secondary)',
                                }}
                            >
                                <Database size={13} />
                            </button>
                        </div>
                    </div>
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('cfg.clickAction.jsonStatic')}
                        </label>
                        <textarea
                            value={action.json ?? ''}
                            onChange={(e) => setAction({ ...action, json: e.target.value })}
                            rows={4}
                            placeholder='{"key": "value"}'
                            className={inputCls}
                            style={{ ...inputStyle, fontFamily: 'monospace', resize: 'vertical' }}
                        />
                    </div>
                </div>
            )}

            {action.kind === 'popup-html' && (
                <div className="space-y-3">
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('cond.srcDatapoint')}
                        </label>
                        <div className="flex gap-1">
                            <input
                                type="text"
                                value={action.dp ?? ''}
                                onChange={(e) => setAction({ ...action, dp: e.target.value })}
                                placeholder={t('cfg.clickAction.dpOrEmpty')}
                                className={inputCls}
                                style={{ ...inputStyle, flex: 1 }}
                            />
                            <button
                                onClick={() => setDpPickerTarget('html-dp')}
                                className="px-2 rounded-lg"
                                style={{
                                    background: 'var(--app-bg)',
                                    border: '1px solid var(--app-border)',
                                    color: 'var(--text-secondary)',
                                }}
                            >
                                <Database size={13} />
                            </button>
                        </div>
                    </div>
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('cfg.clickAction.htmlStatic')}
                        </label>
                        <textarea
                            value={action.html ?? ''}
                            onChange={(e) => setAction({ ...action, html: e.target.value })}
                            rows={5}
                            placeholder={t('cfg.clickAction.htmlPlaceholder')}
                            className={inputCls}
                            style={{ ...inputStyle, fontFamily: 'monospace', resize: 'vertical' }}
                        />
                    </div>
                </div>
            )}

            {action.kind === 'popup-thermostat' && (
                <div className="space-y-3">
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('cfg.clickAction.setpointDp')}
                        </label>
                        <div className="flex gap-1">
                            <input
                                type="text"
                                value={action.setpointDp ?? ''}
                                onChange={(e) => setAction({ ...action, setpointDp: e.target.value })}
                                placeholder={t('cfg.clickAction.setpointPlaceholder')}
                                className={inputCls}
                                style={{ ...inputStyle, flex: 1 }}
                            />
                            <button
                                onClick={() => setDpPickerTarget('thermo-setpoint')}
                                className="px-2 rounded-lg"
                                style={{
                                    background: 'var(--app-bg)',
                                    border: '1px solid var(--app-border)',
                                    color: 'var(--text-secondary)',
                                }}
                            >
                                <Database size={13} />
                            </button>
                        </div>
                    </div>
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('wf.thermo.actualDp')}
                        </label>
                        <div className="flex gap-1">
                            <input
                                type="text"
                                value={action.modeDp ?? ''}
                                onChange={(e) => setAction({ ...action, modeDp: e.target.value })}
                                placeholder={t('cfg.clickAction.actualPlaceholder')}
                                className={inputCls}
                                style={{ ...inputStyle, flex: 1 }}
                            />
                            <button
                                onClick={() => setDpPickerTarget('thermo-mode')}
                                className="px-2 rounded-lg"
                                style={{
                                    background: 'var(--app-bg)',
                                    border: '1px solid var(--app-border)',
                                    color: 'var(--text-secondary)',
                                }}
                            >
                                <Database size={13} />
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {action.kind === 'popup-widget' &&
                (() => {
                    const selectedId = action.widgetId ?? '';
                    const filteredWidgets = allWidgets
                        .filter((w) => w.id !== config.id)
                        .sort((a, b) => (a.title || a.type).localeCompare(b.title || b.type, 'de'))
                        .filter((w) => {
                            if (!widgetSearch) return true;
                            const q = widgetSearch.toLowerCase();
                            return (
                                (w.title || w.type).toLowerCase().includes(q) ||
                                w.id.toLowerCase().includes(q) ||
                                w.type.toLowerCase().includes(q)
                            );
                        });
                    const rowStyle = (id: string): React.CSSProperties => ({
                        padding: '4px 8px',
                        cursor: 'pointer',
                        background: selectedId === id ? 'var(--accent)' : 'transparent',
                        color: selectedId === id ? '#fff' : 'var(--text-primary)',
                        borderRadius: 4,
                    });
                    return (
                        <div className="space-y-1.5">
                            <label className={labelCls} style={labelStyle}>
                                {t('cfg.clickAction.targetWidget')}
                            </label>
                            <input
                                type="text"
                                value={widgetSearch}
                                onChange={(e) => setWidgetSearch(e.target.value)}
                                placeholder={t('cfg.clickAction.searchWidget')}
                                className={inputCls}
                                style={inputStyle}
                            />
                            <div
                                style={{
                                    ...inputStyle,
                                    padding: '4px',
                                    maxHeight: 180,
                                    overflowY: 'auto',
                                    borderRadius: 8,
                                }}
                            >
                                {/* header */}
                                <div
                                    className="grid gap-x-2 px-2 pb-1 text-[10px]"
                                    style={{
                                        gridTemplateColumns: '1fr 90px 1fr',
                                        color: 'var(--text-secondary)',
                                        borderBottom: '1px solid var(--app-border)',
                                    }}
                                >
                                    <span>{t('cgc.title')}</span>
                                    <span>{t('editor.manual.type')}</span>
                                    <span>ID</span>
                                </div>
                                {/* "this widget" row */}
                                <div
                                    className="grid gap-x-2 px-2 rounded text-xs"
                                    style={{ ...rowStyle(''), gridTemplateColumns: '1fr 90px 1fr' }}
                                    onClick={() => setAction({ ...action, widgetId: undefined })}
                                >
                                    <span className="truncate italic">{t('cfg.clickAction.thisWidget')}</span>
                                    <span />
                                    <span />
                                </div>
                                {filteredWidgets.map((w) => (
                                    <div
                                        key={w.id}
                                        className="grid gap-x-2 px-2 rounded text-xs"
                                        style={{ ...rowStyle(w.id), gridTemplateColumns: '1fr 90px 1fr' }}
                                        onClick={() => setAction({ ...action, widgetId: w.id })}
                                    >
                                        <span className="truncate">{w.title || '–'}</span>
                                        <span className="truncate" style={{ opacity: 0.75 }}>
                                            {w.type}
                                        </span>
                                        <span className="truncate" style={{ opacity: 0.6, fontFamily: 'monospace' }}>
                                            {w.id}
                                        </span>
                                    </div>
                                ))}
                                {filteredWidgets.length === 0 && (
                                    <div className="px-2 py-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                                        {t('mirror.noWidgets')}
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                })()}

            {action.kind === 'popup-dps' && (
                <div className="space-y-3">
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('cfg.clickAction.scope')}
                        </label>
                        <select
                            value={action.scope ?? 'parent'}
                            onChange={(e) =>
                                setAction({ ...action, scope: e.target.value as 'parent' | 'channel' | 'device' })
                            }
                            className={inputCls}
                            style={inputStyle}
                        >
                            <option value="parent">{t('cfg.clickAction.scopeParent')}</option>
                            <option value="channel">{t('cfg.clickAction.scopeChannel')}</option>
                            <option value="device">{t('cfg.clickAction.scopeDevice')}</option>
                        </select>
                        <p
                            className="text-[10px] mt-1 leading-tight"
                            style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                        >
                            {t('cfg.clickAction.scopeHint')}
                        </p>
                    </div>
                    <Toggle
                        checked={!!action.relevantOnly}
                        onChange={(v) => setAction({ ...action, relevantOnly: v || undefined })}
                        label={t('cfg.clickAction.relevantOnly')}
                    />
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('cfg.clickAction.dpsDp')}
                        </label>
                        <div className="flex gap-1">
                            <input
                                type="text"
                                value={action.dp ?? ''}
                                onChange={(e) => setAction({ ...action, dp: e.target.value || undefined })}
                                placeholder={config.datapoint || t('cfg.clickAction.egDpsDp')}
                                className={inputCls}
                                style={{ ...inputStyle, flex: 1 }}
                            />
                            <button
                                onClick={() => setDpPickerTarget('dps-dp')}
                                className="px-2 rounded-lg"
                                style={{
                                    background: 'var(--app-bg)',
                                    border: '1px solid var(--app-border)',
                                    color: 'var(--text-secondary)',
                                }}
                            >
                                <Database size={13} />
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {action.kind === 'popup-view' && (
                <div>
                    <label className={labelCls} style={labelStyle}>
                        Popup-View
                    </label>
                    <select
                        value={action.viewId}
                        onChange={(e) => setAction({ ...action, viewId: e.target.value })}
                        className={inputCls}
                        style={inputStyle}
                    >
                        <option value="">{t('cfg.clickAction.pickView')}</option>
                        {popupViews.map((v) => (
                            <option key={v.id} value={v.id}>
                                {v.name}
                            </option>
                        ))}
                    </select>
                    {popupViews.length === 0 && (
                        <p className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.clickAction.noViews')}
                        </p>
                    )}

                    <label className={labelCls} style={{ ...labelStyle, marginTop: 12 }}>
                        {t('cfg.clickAction.viewDp')}
                    </label>
                    <div className="flex gap-1">
                        <input
                            type="text"
                            value={action.dp ?? ''}
                            onChange={(e) => setAction({ ...action, dp: e.target.value || undefined })}
                            placeholder={config.datapoint || t('cfg.clickAction.egViewDp')}
                            className={inputCls}
                            style={{ ...inputStyle, flex: 1 }}
                        />
                        <button
                            onClick={() => setDpPickerTarget('view-dp')}
                            className="px-2 rounded-lg"
                            style={{
                                background: 'var(--app-bg)',
                                border: '1px solid var(--app-border)',
                                color: 'var(--text-secondary)',
                            }}
                        >
                            <Database size={13} />
                        </button>
                    </div>
                    <p
                        className="text-[10px] mt-1 leading-tight"
                        style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                    >
                        {withMono(t('cfg.clickAction.viewDpHint'))}
                    </p>
                </div>
            )}

            {action.kind === 'link-tab' && (
                <div className="space-y-3">
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            Layout
                        </label>
                        <select
                            value={action.layoutId}
                            onChange={(e) => {
                                const lay = layouts.find((l) => l.id === e.target.value);
                                const firstSec = lay?.sections[0];
                                setAction({
                                    kind: 'link-tab',
                                    layoutId: e.target.value,
                                    sectionId: firstSec?.id,
                                    tabId: firstSec?.tabs[0]?.id ?? '',
                                });
                            }}
                            className={inputCls}
                            style={inputStyle}
                        >
                            {layouts.map((l) => (
                                <option key={l.id} value={l.id}>
                                    {l.name}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            Tab
                        </label>
                        <select
                            value={action.tabId}
                            onChange={(e) => {
                                const sel = tabsForLayout.find((x) => x.tab.id === e.target.value);
                                setAction({ ...action, tabId: e.target.value, sectionId: sel?.sectionId });
                            }}
                            className={inputCls}
                            style={inputStyle}
                        >
                            {tabsForLayout.map(({ tab, sectionName }) => (
                                <option key={tab.id} value={tab.id}>
                                    {multiSection ? `${sectionName} · ${tab.name}` : tab.name}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>
            )}

            {action.kind === 'link-external' && (
                <div className="space-y-3">
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            URL
                        </label>
                        <input
                            type="text"
                            value={action.url}
                            onChange={(e) => setAction({ ...action, url: e.target.value })}
                            placeholder={t('cfg.clickAction.urlPlaceholder')}
                            className={inputCls}
                            style={inputStyle}
                        />
                        <UrlPlaceholderHint />
                    </div>
                    <Toggle
                        checked={action.newTab ?? false}
                        onChange={(v) => setAction({ ...action, newTab: v })}
                        label={t('feed.open.newTab')}
                    />
                    {!action.newTab && (
                        <p
                            className="text-[11px] px-2 py-1.5 rounded-lg"
                            style={{
                                background: 'var(--accent-red, #ef4444)11',
                                color: 'var(--accent-red, #ef4444)',
                                border: '1px solid var(--accent-red, #ef4444)33',
                            }}
                        >
                            {t('cfg.clickAction.leaveWarning')}
                        </p>
                    )}
                </div>
            )}

            {action.kind === 'link-widget' && (
                <div className="space-y-3">
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            Layout
                        </label>
                        <select
                            value={action.layoutId}
                            onChange={(e) => {
                                const lay = layouts.find((l) => l.id === e.target.value);
                                const firstSec = lay?.sections[0];
                                const tab = firstSec?.tabs[0];
                                setAction({
                                    kind: 'link-widget',
                                    layoutId: e.target.value,
                                    sectionId: firstSec?.id,
                                    tabId: tab?.id ?? '',
                                    widgetId: tab?.widgets[0]?.id ?? '',
                                });
                            }}
                            className={inputCls}
                            style={inputStyle}
                        >
                            {layouts.map((l) => (
                                <option key={l.id} value={l.id}>
                                    {l.name}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            Tab
                        </label>
                        <select
                            value={action.tabId}
                            onChange={(e) => {
                                const sel = tabsForLayout.find((x) => x.tab.id === e.target.value);
                                setAction({
                                    ...action,
                                    tabId: e.target.value,
                                    sectionId: sel?.sectionId,
                                    widgetId: sel?.tab.widgets[0]?.id ?? '',
                                });
                            }}
                            className={inputCls}
                            style={inputStyle}
                        >
                            {tabsForLayout.map(({ tab, sectionName }) => (
                                <option key={tab.id} value={tab.id}>
                                    {multiSection ? `${sectionName} · ${tab.name}` : tab.name}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            Widget
                        </label>
                        <select
                            value={action.widgetId}
                            onChange={(e) => setAction({ ...action, widgetId: e.target.value })}
                            className={inputCls}
                            style={inputStyle}
                        >
                            {widgetsForTab.map((w) => (
                                <option key={w.id} value={w.id}>
                                    {w.title || w.type} ({w.id})
                                </option>
                            ))}
                        </select>
                    </div>
                </div>
            )}

            {/* ── Popup-wide options (for all popup-* modes) ── */}
            {isPopup && !hidePopupOptions && (
                <div className="space-y-3 pt-2" style={{ borderTop: '1px solid var(--app-border)' }}>
                    <Toggle
                        checked={popupHideTitle}
                        onChange={(v) => setOpts({ popupHideTitle: v || undefined })}
                        label={t('cfg.clickAction.hideTitle')}
                    />
                    {!popupHideTitle && (
                        <div>
                            <label className={labelCls} style={labelStyle}>
                                {t('cfg.clickAction.customTitle')}
                            </label>
                            <input
                                type="text"
                                value={popupTitle}
                                onChange={(e) => setOpts({ popupTitle: e.target.value || undefined })}
                                placeholder={config.title || t('cfg.clickAction.widgetTitle')}
                                className={inputCls}
                                style={inputStyle}
                            />
                            <p
                                className="text-[10px] mt-1 leading-tight"
                                style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                            >
                                <span className="font-mono">{'{{parent}}'}</span> {t('cfg.clickAction.titleHint1')}{' '}
                                <span className="font-mono">[[dp.id]]</span> {t('cfg.clickAction.titleHint2')}
                            </p>
                        </div>
                    )}
                    <Toggle
                        checked={popupFullscreen}
                        onChange={(v) => setOpts({ popupFullscreen: v || undefined })}
                        label={t('slideshow.fullscreen')}
                    />
                    <div>
                        <Toggle
                            checked={popupHideClose}
                            onChange={(v) => setOpts({ popupHideClose: v || undefined })}
                            label={t('cfg.clickAction.hideClose')}
                        />
                        {popupHideClose && (
                            <p
                                className="text-[10px] mt-1 leading-tight"
                                style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                            >
                                {t(
                                    popupFullscreen
                                        ? 'cfg.clickAction.hideCloseHintFullscreen'
                                        : 'cfg.clickAction.hideCloseHint',
                                )}
                            </p>
                        )}
                    </div>
                    {!popupFullscreen && (
                        <div className="flex gap-2">
                            <div className="flex-1">
                                <label className={labelCls} style={labelStyle}>
                                    {t('cfg.clickAction.width')}
                                </label>
                                <input
                                    type="number"
                                    min={200}
                                    max={1600}
                                    step={50}
                                    value={popupWidth ?? ''}
                                    onChange={(e) =>
                                        setOpts({ popupWidth: e.target.value ? Number(e.target.value) : undefined })
                                    }
                                    placeholder="auto"
                                    className={inputCls}
                                    style={inputStyle}
                                />
                            </div>
                            <div className="flex-1">
                                <label className={labelCls} style={labelStyle}>
                                    {t('cfg.clickAction.height')}
                                </label>
                                <input
                                    type="number"
                                    min={200}
                                    max={1200}
                                    step={50}
                                    value={popupHeight ?? ''}
                                    onChange={(e) =>
                                        setOpts({ popupHeight: e.target.value ? Number(e.target.value) : undefined })
                                    }
                                    placeholder="auto"
                                    className={inputCls}
                                    style={inputStyle}
                                />
                            </div>
                        </div>
                    )}
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('cfg.clickAction.autoClose')}
                        </label>
                        <input
                            type="number"
                            min={0}
                            max={3600}
                            step={1}
                            value={popupAutoCloseSec ?? ''}
                            onChange={(e) => {
                                const raw = e.target.value;
                                if (raw === '') return setOpts({ popupAutoCloseSec: undefined });
                                const n = Number(raw);
                                setOpts({ popupAutoCloseSec: Number.isFinite(n) && n >= 0 ? n : undefined });
                            }}
                            placeholder="View/Global"
                            className={inputCls}
                            style={inputStyle}
                        />
                    </div>
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('cfg.clickAction.countdown')}
                        </label>
                        <PopupCountdownSelect
                            value={popupAutoCloseCountdown}
                            onChange={(pos) => setOpts({ popupAutoCloseCountdown: pos })}
                            inheritLabel="View/Global"
                            className={inputCls}
                            style={inputStyle}
                        />
                    </div>
                    <div className="flex gap-2">
                        <div className="flex-1">
                            <label className={labelCls} style={labelStyle}>
                                {t('cfg.clickAction.transparency')}
                            </label>
                            <input
                                type="number"
                                min={0}
                                max={MAX_POPUP_TRANSPARENCY}
                                step={5}
                                value={popupTransparency ?? ''}
                                onChange={(e) => setOpts({ popupTransparency: pctOrUndefined(e.target.value) })}
                                placeholder="View/Global"
                                className={inputCls}
                                style={inputStyle}
                            />
                        </div>
                        <div className="flex-1">
                            <label className={labelCls} style={labelStyle}>
                                {t('cfg.clickAction.backdropDim')}
                            </label>
                            <input
                                type="number"
                                min={0}
                                max={100}
                                step={5}
                                value={popupBackdropDim ?? ''}
                                onChange={(e) => setOpts({ popupBackdropDim: pctOrUndefined(e.target.value) })}
                                placeholder="View/Global"
                                className={inputCls}
                                style={inputStyle}
                            />
                        </div>
                    </div>
                    <PopupBackgroundField
                        label={t('cfg.clickAction.background')}
                        value={popupBackground}
                        onChange={(v) => setOpts({ popupBackground: colorOrUndefined(v) })}
                        inheritLabel="View/Global"
                    />
                    <BackgroundImageField
                        value={activeBgImage(o.popupBackgroundImage)}
                        onChange={(v) => setOpts({ popupBackgroundImage: v })}
                        inheritLabel={t('cfg.clickAction.inheritEmpty')}
                    />
                    <div>
                        <label className={labelCls} style={labelStyle}>
                            {t('cfg.clickAction.padding')}
                        </label>
                        <input
                            type="number"
                            min={0}
                            max={MAX_POPUP_PADDING}
                            step={2}
                            value={popupPadding ?? ''}
                            onChange={(e) => setOpts({ popupPadding: pxOrUndefined(e.target.value) })}
                            placeholder="View/Global"
                            className={inputCls}
                            style={inputStyle}
                        />
                    </div>
                </div>
            )}

            {/* DatapointPicker modals */}
            {dpPickerTarget && (
                <DatapointPicker
                    currentValue={(() => {
                        if (dpPickerTarget === 'image-dp')
                            return action.kind === 'popup-image' ? (action.dp ?? '') : '';
                        if (dpPickerTarget === 'json-dp') return action.kind === 'popup-json' ? (action.dp ?? '') : '';
                        if (dpPickerTarget === 'html-dp') return action.kind === 'popup-html' ? (action.dp ?? '') : '';
                        if (dpPickerTarget === 'thermo-setpoint')
                            return action.kind === 'popup-thermostat' ? (action.setpointDp ?? '') : '';
                        if (dpPickerTarget === 'thermo-mode')
                            return action.kind === 'popup-thermostat' ? (action.modeDp ?? '') : '';
                        if (dpPickerTarget === 'view-dp') return action.kind === 'popup-view' ? (action.dp ?? '') : '';
                        if (dpPickerTarget === 'dps-dp') return action.kind === 'popup-dps' ? (action.dp ?? '') : '';
                        return '';
                    })()}
                    onSelect={(id) => {
                        if (dpPickerTarget === 'image-dp' && action.kind === 'popup-image')
                            setAction({ ...action, dp: id });
                        if (dpPickerTarget === 'json-dp' && action.kind === 'popup-json')
                            setAction({ ...action, dp: id });
                        if (dpPickerTarget === 'html-dp' && action.kind === 'popup-html')
                            setAction({ ...action, dp: id });
                        if (dpPickerTarget === 'thermo-setpoint' && action.kind === 'popup-thermostat')
                            setAction({ ...action, setpointDp: id });
                        if (dpPickerTarget === 'thermo-mode' && action.kind === 'popup-thermostat')
                            setAction({ ...action, modeDp: id });
                        if (dpPickerTarget === 'view-dp' && action.kind === 'popup-view')
                            setAction({ ...action, dp: id });
                        if (dpPickerTarget === 'dps-dp' && action.kind === 'popup-dps')
                            setAction({ ...action, dp: id });
                        setDpPickerTarget(null);
                    }}
                    onClose={() => setDpPickerTarget(null)}
                />
            )}
        </div>
    );
}
