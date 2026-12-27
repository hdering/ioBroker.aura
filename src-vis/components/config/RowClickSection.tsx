import type { ReactNode } from 'react';
import type { BackgroundImage, ClickAction, PopupCountdownPosition, WidgetConfig } from '../../types';
import {
    DEFAULT_ROW_CLICK_ACTION,
    resolveRowAction,
    rowWidgetType,
    ROW_FALLBACK_VIEW_ID,
    type RowClickSetting,
    type RowPopupOptions,
} from '../../utils/rowClickAction';
import { lookupDatapointEntry, lookupDatapointName } from '../../hooks/useDatapointList';
import { usePopupConfigStore } from '../../store/popupConfigStore';
import { ROW_TYPE_LABEL } from '../../utils/rowPopupViews';
import { ClickActionEditor } from './ClickActionEditor';
import { useT, type TranslationKey } from '../../i18n';

type Mode = 'auto' | 'off' | 'custom';

const ENTRY_MODE_HINT: Record<string, TranslationKey> = {
    inherit: 'cfg.rowClick.hintInherit',
    auto: 'cfg.rowClick.hintAuto',
    off: 'cfg.rowClick.hintOff',
    own: 'cfg.rowClick.hintOwn',
};

/**
 * Per-entry click action. Beyond inherit/auto/off it offers a fully custom action
 * through the regular ClickActionEditor, so one row can open a widget popup while
 * the next jumps to another tab. The popup size block stays list-wide and is hidden
 * here; only the heading gets a per-entry override, because that is the one thing
 * that is genuinely per datapoint.
 */
export function RowClickEntryField({
    config,
    value,
    onChange,
    popupTitle,
    onPopupTitleChange,
    titlePlaceholder,
    popupHideTitle,
    onPopupHideTitleChange,
    listHidesTitle,
}: {
    /** The list widget's config - the editor uses it for layout/widget pickers. */
    config: WidgetConfig;
    value: RowClickSetting | undefined;
    onChange: (next: RowClickSetting | undefined) => void;
    /** Per-entry popup heading; empty = list-wide title, else the row name. */
    popupTitle?: string;
    onPopupTitleChange?: (next: string | undefined) => void;
    /** What the popup shows when no per-entry title is set (row name / list title). */
    titlePlaceholder?: string;
    /** Per-entry title bar: undefined = inherit, true = hide, false = force show. */
    popupHideTitle?: boolean;
    onPopupHideTitleChange?: (next: boolean | undefined) => void;
    /** The list-wide setting, so "Wie Liste" can show what it resolves to. */
    listHidesTitle?: boolean;
}) {
    const t = useT();
    const current = value === undefined ? 'inherit' : value === 'auto' ? 'auto' : value.kind === 'none' ? 'off' : 'own';
    const custom = current === 'own' ? (value as ClickAction) : undefined;
    // Navigation actions have no header of their own, so the field would be dead.
    const opensPopup = current !== 'off' && (!custom || custom.kind.startsWith('popup-'));

    return (
        <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
                <label className="text-[10px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                    {t('cfg.rowClick.label')}
                </label>
                <select
                    value={current}
                    onChange={(e) => {
                        const v = e.target.value;
                        if (v === 'inherit') onChange(undefined);
                        else if (v === 'auto') onChange('auto');
                        else if (v === 'off') onChange({ kind: 'none' });
                        else onChange(DEFAULT_ROW_CLICK_ACTION);
                    }}
                    className="text-[10px] rounded px-2 py-0.5 focus:outline-none"
                    style={{
                        width: 150,
                        background: 'var(--app-bg)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--app-border)',
                    }}
                >
                    <option value="inherit">{t('cfg.rowClick.asList')}</option>
                    <option value="auto">{t('autolist.auto')}</option>
                    <option value="off">{t('common.off')}</option>
                    <option value="own">{t('cfg.rowClick.custom')}</option>
                </select>
            </div>
            <p className="text-[9px] leading-tight" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                {t(ENTRY_MODE_HINT[current])}
            </p>
            {current === 'own' && (
                <div
                    className="rounded-lg p-2 mt-1"
                    style={{ background: 'var(--app-surface)', border: '1px solid var(--app-border)' }}
                >
                    <ClickActionEditor
                        config={{ ...config, options: { clickAction: custom } }}
                        onConfigChange={(next) => {
                            const action = next.options?.clickAction as ClickAction | undefined;
                            onChange(action ?? { kind: 'none' });
                        }}
                        hidePopupOptions
                        hideNone
                    />
                </div>
            )}
            {opensPopup && onPopupHideTitleChange && (
                <div className="flex items-center justify-between gap-2 pt-0.5">
                    <label className="text-[10px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                        {t('cfg.rowClick.titleBar')}
                    </label>
                    <select
                        value={popupHideTitle === undefined ? 'inherit' : popupHideTitle ? 'hide' : 'show'}
                        onChange={(e) => {
                            const v = e.target.value;
                            onPopupHideTitleChange(v === 'inherit' ? undefined : v === 'hide');
                        }}
                        className="text-[10px] rounded px-2 py-0.5 focus:outline-none"
                        style={{
                            width: 150,
                            background: 'var(--app-bg)',
                            color: 'var(--text-primary)',
                            border: '1px solid var(--app-border)',
                        }}
                    >
                        <option value="inherit">
                            {listHidesTitle ? t('cfg.rowClick.asListOff') : t('cfg.rowClick.asListOn')}
                        </option>
                        <option value="show">{t('statusItems.show')}</option>
                        <option value="hide">{t('dashboard.toggle.hide')}</option>
                    </select>
                </div>
            )}
            {opensPopup && onPopupTitleChange && !(popupHideTitle ?? listHidesTitle) && (
                <div className="pt-0.5">
                    <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                        {t('cfg.rowClick.popupTitle')}
                    </label>
                    <input
                        type="text"
                        value={popupTitle ?? ''}
                        onChange={(e) => onPopupTitleChange(e.target.value || undefined)}
                        placeholder={titlePlaceholder || t('cfg.rowClick.dpName')}
                        className="w-full text-[10px] rounded px-2 py-0.5 focus:outline-none"
                        style={{
                            background: 'var(--app-bg)',
                            color: 'var(--text-primary)',
                            border: '1px solid var(--app-border)',
                        }}
                    />
                    {/* Tokens resolve against the clicked row, so one title serves every row. */}
                    <p
                        className="text-[9px] mt-0.5 leading-tight"
                        style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                    >
                        <span className="font-mono">{'{{name}}'}</span> /{' '}
                        <span className="font-mono">{'{{parent}}'}</span> /{' '}
                        <span className="font-mono">{'{{parent2}}'}</span> {t('cfg.rowClick.ofClickedRow')}{' '}
                        <span className="font-mono">[[dp.id]]</span> {t('cfg.rowClick.showsValue')}
                    </p>
                </div>
            )}
        </div>
    );
}

/** A list row as far as the overview needs it. */
export interface RowOverviewEntry {
    id: string;
    label?: string;
    role?: string;
    clickAction?: RowClickSetting;
}

/**
 * Under "Automatisch": what each row was recognised as and which popup a click opens.
 * Runs the same resolveRowAction as the click itself, so it never tells a different
 * story - type defaults, a deleted row popup and a row's own setting included.
 */
function RowAutoOverview({ entries, listSetting }: { entries: RowOverviewEntry[]; listSetting: RowClickSetting }) {
    const t = useT();
    const typeDefaults = usePopupConfigStore((s) => s.typeDefaults);
    const views = usePopupConfigStore((s) => s.views);
    const rowTypeViews = usePopupConfigStore((s) => s.rowTypeViews);
    const rows = entries
        .filter((e) => !!e.id)
        .map((e) => {
            const cached = e.role ? null : lookupDatapointEntry(e.id);
            const role = e.role ?? cached?.role;
            const type = cached?.type;
            const kind = rowWidgetType(role, type);
            const action = resolveRowAction(
                e.id,
                e.clickAction ?? listSetting,
                { typeDefaults, rowTypeViews, hasView: (id) => views.some((v) => v.id === id) },
                { role, type },
            );
            const popup = !action
                ? t('cfg.rowClick.noPopup')
                : action.kind === 'popup-view'
                  ? action.viewId === ROW_FALLBACK_VIEW_ID
                      ? t('cfg.rowClick.defaultDp')
                      : (views.find((v) => v.id === action.viewId)?.name ?? action.viewId)
                  : t('cfg.rowClick.ownAction');
            return {
                id: e.id,
                name: e.label || lookupDatapointName(e.id) || e.id,
                kind: kind ? (ROW_TYPE_LABEL[kind] ?? kind) : t('cfg.rowClick.notDetected'),
                popup,
            };
        });
    if (rows.length === 0) return null;
    const cell = 'py-1 pr-2 align-top';
    return (
        <>
            <table
                className="aura-row-auto-overview w-full text-[10px] mt-2"
                style={{ color: 'var(--text-secondary)' }}
            >
                <thead>
                    <tr style={{ color: 'var(--text-primary)' }}>
                        <th className={`${cell} text-left font-medium`}>{t('cfg.rowClick.colEntry')}</th>
                        <th className={`${cell} text-left font-medium`}>{t('cfg.rowClick.colKind')}</th>
                        <th className={`${cell} text-left font-medium`}>{t('cfg.rowClick.colOpens')}</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((r) => (
                        <tr key={r.id} style={{ borderTop: '1px solid var(--app-border)' }}>
                            <td className={`${cell} break-all`} title={r.id}>
                                {r.name}
                            </td>
                            <td className={cell}>{r.kind}</td>
                            <td className={cell}>{r.popup}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            <p className="text-[10px] mt-1.5" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                {t('cfg.rowClick.overviewHint')}
            </p>
        </>
    );
}

const MODES: { value: Mode; labelKey: TranslationKey }[] = [
    { value: 'auto', labelKey: 'autolist.auto' },
    { value: 'off', labelKey: 'common.off' },
    { value: 'custom', labelKey: 'cfg.rowClick.custom' },
];

/**
 * "Klick auf Zeile" - shared by the static and the dynamic list config panel.
 *
 * Default (nothing stored) is "Aus" - a row click does nothing until an action is
 * picked. "Eigene Aktion" then starts from DEFAULT_ROW_CLICK_ACTION (the datapoint
 * list of the clicked row's branch). Automatic mode derives the popup from each
 * row's datapoint role instead, so a dimmer row opens the dimmer popup and a sensor
 * row the generic datapoint popup. A custom
 * action reuses the regular ClickActionEditor through a proxy config: it reads
 * options.clickAction / popupTitle / popupWidth / popupHeight / popupFullscreen / popupAutoCloseSec,
 * which are mapped onto the row* option keys here.
 */
export function RowClickSection({
    config,
    opts,
    onChange,
    allowAuto = true,
    hint,
    defaultAction = DEFAULT_ROW_CLICK_ACTION,
    entries,
    bare,
}: {
    config: WidgetConfig;
    opts: RowPopupOptions;
    onChange: (patch: RowPopupOptions) => void;
    /** False where rows carry no datapoint to derive a popup from (JSON table). */
    allowAuto?: boolean;
    /** Shown under the custom action, e.g. the tokens the clicked row provides. */
    hint?: ReactNode;
    /** What "Eigene Aktion" starts from. Default: the datapoint list of the row's branch. */
    defaultAction?: ClickAction;
    /** The list's rows - under "Automatisch" each one shows what it was recognised as. */
    entries?: RowOverviewEntry[];
    /** Without the divider and the "Klick auf Zeile" label - the owner puts its own heading above. */
    bare?: boolean;
}) {
    const t = useT();
    const stored = opts.rowClickAction;
    // undefined = not configured = off, so rows stay inert until an action is picked.
    const mode: Mode =
        stored === undefined ? 'off' : stored === 'auto' ? 'auto' : stored.kind === 'none' ? 'off' : 'custom';
    const customAction = typeof stored === 'object' ? stored : defaultAction;

    const setMode = (next: Mode) => {
        if (next === mode) return;
        if (next === 'auto') return onChange({ rowClickAction: 'auto' });
        if (next === 'off') return onChange({ rowClickAction: { kind: 'none' } });
        onChange({ rowClickAction: defaultAction });
    };

    return (
        <div>
            {!bare && (
                <>
                    <div style={{ height: 1, background: 'var(--app-border)', marginBottom: 10 }} />
                    <label className="text-[11px] mb-1.5 block" style={{ color: 'var(--text-secondary)' }}>
                        {t('cfg.rowClick.label')}
                    </label>
                </>
            )}
            <div className="flex gap-1 mb-1.5">
                {MODES.filter((m) => allowAuto || m.value !== 'auto').map((m) => (
                    <button
                        key={m.value}
                        onClick={() => setMode(m.value)}
                        className="flex-1 text-[11px] rounded-lg px-2 py-1.5 transition-colors"
                        style={{
                            background: mode === m.value ? 'var(--accent)' : 'var(--app-bg)',
                            color: mode === m.value ? '#fff' : 'var(--text-secondary)',
                            border: `1px solid ${mode === m.value ? 'var(--accent)' : 'var(--app-border)'}`,
                        }}
                    >
                        {t(m.labelKey)}
                    </button>
                ))}
            </div>
            {mode === 'auto' && (
                <>
                    <p className="text-[10px] leading-tight" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                        {t('cfg.rowClick.autoHint')}
                    </p>
                    {entries && <RowAutoOverview entries={entries} listSetting="auto" />}
                </>
            )}
            {mode === 'custom' && (
                <ClickActionEditor
                    config={{
                        ...config,
                        options: {
                            clickAction: customAction,
                            popupTitle: opts.rowPopupTitle,
                            popupHideTitle: opts.rowPopupHideTitle,
                            popupWidth: opts.rowPopupWidth,
                            popupHeight: opts.rowPopupHeight,
                            popupFullscreen: opts.rowPopupFullscreen,
                            popupHideClose: opts.rowPopupHideClose,
                            popupAutoCloseSec: opts.rowPopupAutoCloseSec,
                            popupAutoCloseCountdown: opts.rowPopupAutoCloseCountdown,
                            popupTransparency: opts.rowPopupTransparency,
                            popupBackdropDim: opts.rowPopupBackdropDim,
                            popupBackground: opts.rowPopupBackground,
                            popupPadding: opts.rowPopupPadding,
                            popupBackgroundImage: opts.rowPopupBackgroundImage,
                        },
                    }}
                    onConfigChange={(next) => {
                        const o = next.options ?? {};
                        onChange({
                            rowClickAction: (o.clickAction as ClickAction | undefined) ?? { kind: 'none' },
                            rowPopupTitle: o.popupTitle as string | undefined,
                            rowPopupHideTitle: o.popupHideTitle as boolean | undefined,
                            rowPopupWidth: o.popupWidth as number | undefined,
                            rowPopupHeight: o.popupHeight as number | undefined,
                            rowPopupFullscreen: (o.popupFullscreen as boolean) || undefined,
                            rowPopupHideClose: (o.popupHideClose as boolean) || undefined,
                            rowPopupAutoCloseSec: o.popupAutoCloseSec as number | undefined,
                            rowPopupAutoCloseCountdown: o.popupAutoCloseCountdown as PopupCountdownPosition | undefined,
                            rowPopupTransparency: o.popupTransparency as number | undefined,
                            rowPopupBackdropDim: o.popupBackdropDim as number | undefined,
                            rowPopupBackground: o.popupBackground as string | undefined,
                            rowPopupPadding: o.popupPadding as number | undefined,
                            rowPopupBackgroundImage: o.popupBackgroundImage as BackgroundImage | undefined,
                        });
                    }}
                    hideNone
                />
            )}
            {mode === 'custom' && hint}
        </div>
    );
}
