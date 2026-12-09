// „Geschützte Widgets“ on the Zugriffsschutz page: every widget with a PIN of its
// own — on its display (view PIN), on its controls (options.actionPin) or the
// alarm keypad — with what exactly is guarded, how long an entered PIN stays open
// and a jump to the widget in the editor. Read-only: the settings themselves are
// edited in the widget's menu › Zugriffsschutz, where all their options are.

import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, Eye, Hand } from 'lucide-react';
import type { DashboardLayout } from '../../../../store/dashboardStore';
import type { WidgetConfig } from '../../../../types';
import type { PopupView } from '../../../../store/popupConfigStore';
import { usePinCodeStore } from '../../../../store/pinCodeStore';
import { hasPin } from '../../../../utils/pinLock';
import { DEFAULT_WINDOW_SEC, readActionPin } from '../../../../utils/actionPin';
import { dpLabels, pinActionsFor } from '../../../../utils/widgetPinActions';
import { useT, type TranslationKey } from '../../../../i18n';
import { WIDGET_BY_TYPE } from '../../../../widgetRegistry';
import { Card, IconBtn } from './pieces';

/** Every widget object below `node` — tab widgets, inline group children, device-card children. */
export function eachWidget(node: unknown, visit: (w: WidgetConfig) => void, depth = 0): void {
    if (!node || typeof node !== 'object' || depth > 40) return;
    if (Array.isArray(node)) {
        for (const x of node) eachWidget(x, visit, depth + 1);
        return;
    }
    const o = node as Record<string, unknown>;
    if (typeof o.id === 'string' && typeof o.type === 'string' && 'gridPos' in o) visit(o as unknown as WidgetConfig);
    for (const v of Object.values(o)) if (v && typeof v === 'object') eachWidget(v, visit, depth + 1);
}

/** The view PIN of a widget — set (pinCode) or stored in the vault (stub). */
export function widgetViewCode(w: WidgetConfig): string | undefined {
    return (hasPin(w) || w.pinCode) && w.pinCode ? w.pinCode : undefined;
}

interface ProtectedWidget {
    widget: WidgetConfig;
    /** „Layout › Bereich › Tab“, „Popup › name“, or empty for a group template. */
    path: string;
    /** Editor deep link; null where the editor has no place to jump to (group template). */
    link: string | null;
}

/** All widgets with a PIN of their own, in dashboard order. */
export function protectedWidgets(
    layouts: DashboardLayout[],
    groupDefs: Record<string, WidgetConfig[]>,
    popups: PopupView[],
    popupLabel: string,
): ProtectedWidget[] {
    const out: ProtectedWidget[] = [];
    const guarded = (w: WidgetConfig) => {
        const o = (w.options ?? {}) as Record<string, unknown>;
        return (
            !!widgetViewCode(w) ||
            !!readActionPin(o.actionPin) ||
            (w.type === 'alarm' && o.pinCheck === 'aura' && typeof o.pinCode === 'string' && !!o.pinCode)
        );
    };
    const multi = layouts.length > 1;
    for (const l of layouts)
        for (const sec of l.sections)
            for (const tab of sec.tabs) {
                const path = `${multi ? `${l.name} › ` : ''}${sec.name} › ${tab.name}`;
                eachWidget(tab.widgets, (w) => {
                    if (!guarded(w)) return;
                    const link = `/admin/editor?layout=${encodeURIComponent(l.id)}&tab=${encodeURIComponent(
                        tab.id,
                    )}&focus=${encodeURIComponent(w.id)}`;
                    out.push({ widget: w, path, link });
                });
            }
    for (const view of popups)
        eachWidget(view.widgets, (w) => {
            if (guarded(w))
                out.push({
                    widget: w,
                    path: `${popupLabel} › ${view.name}`,
                    link: `/admin/popups/${encodeURIComponent(view.id)}`,
                });
        });
    for (const children of Object.values(groupDefs))
        eachWidget(children, (w) => {
            if (guarded(w)) out.push({ widget: w, path: '', link: null });
        });
    return out;
}

export function WidgetsCard({
    layouts,
    groupDefs,
    popups,
}: {
    layouts: DashboardLayout[];
    groupDefs: Record<string, WidgetConfig[]>;
    popups: PopupView[];
}) {
    const t = useT();
    const popupLabel = t('access.inPopup');
    const rows = useMemo(
        () => protectedWidgets(layouts, groupDefs, popups, popupLabel),
        [layouts, groupDefs, popups, popupLabel],
    );
    return (
        <Card title={t('access.widgets')} padded={false} testId="access-widgets" footer={t('access.widgetsHint')}>
            <div
                className="hidden md:grid grid-cols-[minmax(0,1fr)_200px_minmax(0,1.2fr)_32px] gap-3 px-4 py-2 text-[10px] uppercase tracking-widest font-semibold border-b"
                style={{ color: 'var(--text-secondary)', borderColor: 'var(--app-border)' }}
            >
                <span>{t('access.colWidget')}</span>
                <span>{t('access.colDisplay')}</span>
                <span>{t('access.colControls')}</span>
                <span />
            </div>
            {rows.length === 0 ? (
                <p className="px-4 py-3 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {t('access.widgetsNone')}
                </p>
            ) : (
                rows.map((r, i) => <WidgetRow key={`${r.widget.id}:${i}`} row={r} />)
            )}
        </Card>
    );
}

function WidgetRow({ row }: { row: ProtectedWidget }) {
    const t = useT();
    const navigate = useNavigate();
    const codes = usePinCodeStore((s) => s.codes);
    const { widget: w, path, link } = row;
    const o = (w.options ?? {}) as Record<string, unknown>;
    const codeName = (id: string) => codes[id]?.name ?? t('pin.unknownCode');

    const typeKey = `widget.${w.type}`;
    const typeName = t(typeKey as TranslationKey);
    const typeLabel = typeName === typeKey ? (WIDGET_BY_TYPE[w.type]?.label ?? w.type) : typeName;

    const viewCode = widgetViewCode(w);
    const ap = readActionPin(o.actionPin);
    const alarmCode = w.type === 'alarm' && o.pinCheck === 'aura' && typeof o.pinCode === 'string' ? o.pinCode : '';

    // What the control PIN covers, in words.
    let scope = '';
    if (ap) {
        if (ap.actions?.length) {
            const labels = Object.fromEntries(
                pinActionsFor(w).map((a) => [a.key, a.label ?? (a.labelKey ? t(a.labelKey) : a.key)]),
            );
            scope = ap.actions.map((k) => labels[k] ?? k).join(', ');
        } else if (ap.dps?.length) {
            const names = dpLabels(w.options);
            scope = ap.dps.map((id) => names[id] ?? id).join(', ');
        } else scope = t('access.scopeAll');
    }
    const relock = ap
        ? ap.relock === 'window' || !ap.relock
            ? t('access.openFor', { sec: String(ap.windowSec ?? DEFAULT_WINDOW_SEC) })
            : t(`apin.relock.${ap.relock}` as TranslationKey)
        : '';

    const sub = (text: string) => (
        <span className="block text-[11px] break-words" style={{ color: 'var(--text-secondary)' }}>
            {text}
        </span>
    );
    const none = (
        <span className="text-xs" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
            –
        </span>
    );

    return (
        <div
            className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_200px_minmax(0,1.2fr)_32px] gap-x-3 gap-y-1.5 items-start px-4 py-2 border-b last:border-b-0"
            style={{ borderColor: 'var(--app-border)' }}
            data-testid={`access-widget-${w.id}`}
        >
            <div className="min-w-0 text-sm" style={{ color: 'var(--text-primary)' }}>
                <span className="block truncate">{w.title || typeLabel}</span>
                {sub(`${typeLabel} · ${path || t('access.inTemplate')}`)}
            </div>
            <div className="text-xs min-w-0" style={{ color: 'var(--text-primary)' }} data-testid="access-widget-view">
                {viewCode ? (
                    <>
                        <span className="inline-flex items-center gap-1.5">
                            <Eye size={12} style={{ color: 'var(--accent)' }} />
                            {codeName(viewCode)}
                        </span>
                        {sub(w.pinRelock === 'session' ? t('apin.relock.session') : t('apin.relock.leave'))}
                    </>
                ) : (
                    none
                )}
            </div>
            <div
                className="text-xs min-w-0"
                style={{ color: 'var(--text-primary)' }}
                data-testid="access-widget-controls"
            >
                {ap ? (
                    <>
                        <span className="inline-flex items-center gap-1.5">
                            <Hand size={12} style={{ color: 'var(--accent)' }} />
                            {codeName(ap.pinCode)}
                        </span>
                        {sub(scope)}
                        {sub(relock)}
                    </>
                ) : alarmCode ? (
                    <>
                        <span className="inline-flex items-center gap-1.5">
                            <Hand size={12} style={{ color: 'var(--accent)' }} />
                            {codeName(alarmCode)}
                        </span>
                        {sub(t('access.alarmKeypad'))}
                    </>
                ) : (
                    none
                )}
            </div>
            <div>
                {link && (
                    <IconBtn title={t('access.openInEditor')} onClick={() => navigate(link)}>
                        <ExternalLink size={13} />
                    </IconBtn>
                )}
            </div>
        </div>
    );
}
