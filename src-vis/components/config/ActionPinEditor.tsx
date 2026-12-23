/**
 * „Zugriffsschutz“ of one widget (context menu › Zugriffsschutz), two independent parts:
 *   - Anzeige schützen: a named PIN on the widget itself (top-level `pinCode`). The
 *     adapter keeps title, datapoints and options in its vault; until the PIN is
 *     entered the frontend shows a padlock tile (LockedWidgetTile).
 *   - Bedienung schützen: a named PIN on the widget's controls (`options.actionPin`).
 *     The widget stays visible; switching, pressing or dragging asks for the PIN first.
 */
import { useMemo, type ReactNode } from 'react';
import type { WidgetConfig } from '../../types';
import { useT } from '../../i18n';
import { PinCodeSelect, PinRemoveButton, pinStored } from './PinCodeSelect';
import { Unavailable, UnavailableReason } from './Unavailable';
import { useDashboardStore, type DashboardLayout } from '../../store/dashboardStore';
import { hasPin, widgetPinKey } from '../../utils/pinLock';
import { collectWidgetDpIds } from '../../utils/dpOptionKeys';
import { dpLabels, pinActionsFor, pinActionsFromEntries } from '../../utils/widgetPinActions';
import { DEFAULT_WINDOW_SEC, readActionPin, type ActionPin, type ActionPinRelock } from '../../utils/actionPin';
import { useAuthStore } from '../../store/authStore';
import { RuleChips, usePrincipals } from '../../pages/admin/layouts/manage/AccessUsers';

const FIELD_STYLE = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};

export function ActionPinEditor({
    config,
    onConfigChange,
}: {
    config: WidgetConfig;
    onConfigChange: (c: WidgetConfig) => void;
}) {
    const t = useT();
    const raw = (config.options?.actionPin ?? null) as Partial<ActionPin> | null;
    const pin = readActionPin(raw);
    const on = !!pin;

    // Datapoints the widget references — the candidates for „nur diese Datenpunkte“.
    const dps = useMemo(() => {
        const { actionPin: _drop, ...rest } = config.options ?? {};
        return collectWidgetDpIds({ datapoint: config.datapoint, options: rest });
    }, [config.datapoint, config.options]);

    const write = (patch: Partial<ActionPin> | null) => {
        const options = { ...config.options };
        if (patch === null) delete options.actionPin;
        else options.actionPin = { ...(raw ?? {}), ...patch };
        onConfigChange({ ...config, options });
    };

    const relock = pin?.relock ?? 'window';
    const selected = pin?.dps ?? [];
    const selectedActions = pin?.actions ?? [];
    const scope: 'all' | 'dps' | 'actions' = selectedActions.length ? 'actions' : selected.length ? 'dps' : 'all';
    const actionOptions = useMemo(() => pinActionsFor(config), [config]);
    const labels = useMemo(() => dpLabels(config.options), [config.options]);

    const label = (text: string) => (
        <div className="text-[11px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
            {text}
        </div>
    );

    return (
        <div className="space-y-5">
            <VisibilitySection config={config} onConfigChange={onConfigChange} />
            <OffInIobroker>
                <ViewPinSection config={config} onConfigChange={onConfigChange} />
            </OffInIobroker>
            <Part title={t('wpin.editor.control')}>
                <div className="space-y-4" data-testid="action-pin-editor">
                    <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {t('apin.editor.intro')}
                    </p>

                    <div>
                        {label(t('pin.field'))}
                        <PinCodeSelect
                            node={{ pinCode: pin?.pinCode }}
                            allowNone={!on}
                            onChange={(patch) => {
                                if (!patch.pinCode) write(null);
                                else write({ pinCode: patch.pinCode });
                            }}
                        />
                        {on && <PinRemoveButton stored={false} onRemove={() => write(null)} />}
                    </div>

                    <div style={{ opacity: on ? 1 : 0.5 }} className="space-y-4">
                        <div>
                            {label(t('apin.editor.relock'))}
                            <div className="flex gap-2">
                                <select
                                    className="flex-1 text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                                    style={FIELD_STYLE}
                                    disabled={!on}
                                    value={relock}
                                    onChange={(e) => write({ relock: e.target.value as ActionPinRelock })}
                                    data-testid="action-pin-relock"
                                >
                                    <option value="each">{t('apin.relock.each')}</option>
                                    <option value="window">{t('apin.relock.window')}</option>
                                    <option value="leave">{t('apin.relock.leave')}</option>
                                    <option value="session">{t('apin.relock.session')}</option>
                                </select>
                                {relock === 'window' && (
                                    <label
                                        className="flex items-center gap-1.5 text-xs"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        <input
                                            type="number"
                                            min={1}
                                            className="w-16 text-xs rounded-lg px-2 py-1.5 focus:outline-none"
                                            style={FIELD_STYLE}
                                            disabled={!on}
                                            value={pin?.windowSec ?? DEFAULT_WINDOW_SEC}
                                            onChange={(e) => {
                                                const n = Number(e.target.value);
                                                if (Number.isFinite(n) && n > 0) write({ windowSec: Math.round(n) });
                                            }}
                                        />
                                        s
                                    </label>
                                )}
                            </div>
                            <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                                {t('apin.editor.relockHint')}
                            </p>
                        </div>

                        <div>
                            {label(t('apin.editor.scope'))}
                            <div className="flex flex-col gap-1.5 text-xs" style={{ color: 'var(--text-primary)' }}>
                                <label className="flex items-center gap-2">
                                    <input
                                        type="radio"
                                        disabled={!on}
                                        checked={scope === 'all'}
                                        onChange={() => write({ dps: [], actions: [] })}
                                        data-testid="action-pin-scope-all"
                                    />
                                    {t('apin.editor.scopeAll')}
                                </label>
                                {actionOptions.length > 0 || pinActionsFromEntries(config.type) ? (
                                    <label
                                        className="flex items-center gap-2"
                                        style={{ opacity: actionOptions.length ? 1 : 0.5 }}
                                        title={actionOptions.length ? undefined : t('apin.editor.noEntries')}
                                    >
                                        <input
                                            type="radio"
                                            disabled={!on || !actionOptions.length}
                                            checked={scope === 'actions'}
                                            onChange={() => write({ dps: [], actions: [actionOptions[0].key] })}
                                            data-testid="action-pin-scope-actions"
                                        />
                                        {t('apin.editor.scopeActions')}
                                    </label>
                                ) : null}
                                <label
                                    className="flex items-center gap-2"
                                    style={{ opacity: dps.length ? 1 : 0.5 }}
                                    title={dps.length ? undefined : t('apin.editor.noDps')}
                                >
                                    <input
                                        type="radio"
                                        disabled={!on || !dps.length}
                                        checked={scope === 'dps'}
                                        onChange={() => write({ actions: [], dps: dps.slice(0, 1) })}
                                        data-testid="action-pin-scope-dps"
                                    />
                                    {t('apin.editor.scopeDps')}
                                </label>
                            </div>
                            {scope === 'actions' && (
                                <div
                                    className="mt-2 rounded-lg px-3 py-2 space-y-1 max-h-48 overflow-auto"
                                    style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                                    data-testid="action-pin-actions"
                                >
                                    {actionOptions.map((a) => (
                                        <label key={a.key} className="flex items-center gap-2 text-xs">
                                            <input
                                                type="checkbox"
                                                checked={selectedActions.includes(a.key)}
                                                onChange={(e) => {
                                                    const next = e.target.checked
                                                        ? [...selectedActions, a.key]
                                                        : selectedActions.filter((k) => k !== a.key);
                                                    // Unticking the last one would mean „everything“ — keep one.
                                                    if (next.length) write({ actions: next });
                                                }}
                                            />
                                            {a.label ?? (a.labelKey ? t(a.labelKey) : a.key)}
                                        </label>
                                    ))}
                                </div>
                            )}
                            {scope === 'dps' && (
                                <div
                                    className="mt-2 rounded-lg px-3 py-2 space-y-1 max-h-48 overflow-auto"
                                    style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                                >
                                    {[...new Set([...dps, ...selected])].map((id) => (
                                        <label key={id} className="flex items-center gap-2 text-xs break-all">
                                            <input
                                                type="checkbox"
                                                checked={selected.includes(id)}
                                                onChange={(e) => {
                                                    const next = e.target.checked
                                                        ? [...selected, id]
                                                        : selected.filter((d) => d !== id);
                                                    // Unticking the last one would mean „everything“ — keep one.
                                                    if (next.length) write({ dps: next });
                                                }}
                                            />
                                            <span>
                                                {labels[id] && <span className="mr-1.5">{labels[id]}</span>}
                                                <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>
                                                    {id}
                                                </span>
                                            </span>
                                        </label>
                                    ))}
                                </div>
                            )}
                        </div>

                        <label
                            className="flex items-center justify-between gap-2 text-xs"
                            style={{ color: 'var(--text-primary)' }}
                        >
                            {t('apin.editor.showLock')}
                            <input
                                type="checkbox"
                                disabled={!on}
                                checked={!pin?.hideLock}
                                onChange={(e) => write({ hideLock: !e.target.checked })}
                            />
                        </label>

                        <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('apin.editor.limit')}
                        </p>
                    </div>
                </div>
            </Part>
        </div>
    );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="rounded-lg px-3 py-3 space-y-3" style={{ border: '1px solid var(--app-border)' }}>
            <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                {title}
            </h3>
            {children}
        </section>
    );
}

/** Where the widget sits: only a widget directly in a tab can carry a view PIN (the vault splits tabs only). */
function placement(layouts: DashboardLayout[], id: string): { topLevel: boolean; covered: boolean } {
    for (const l of layouts)
        for (const sec of l.sections)
            for (const tab of sec.tabs)
                if ((tab.widgets ?? []).some((w) => w.id === id))
                    return { topLevel: true, covered: hasPin(sec) || hasPin(tab) };
    return { topLevel: false, covered: false };
}

/** Which protection runs (#1091), as the login page read it; null before that. */
function useAccessMode() {
    return useAuthStore((s) => s.loginInfo?.mode ?? null);
}

/** The view PIN does not apply in "ioBroker users only": greyed out and locked, kept stored. */
function OffInIobroker({ children }: { children: ReactNode }) {
    const t = useT();
    const off = useAccessMode() === 'iobroker';
    if (!off) return <>{children}</>;
    return (
        <div className="space-y-1.5">
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }} data-aura-view-pin-off>
                {t('wpin.editor.viewPinOff')}
            </p>
            <div
                ref={(el) => {
                    if (el) el.inert = true;
                }}
                style={{ opacity: 0.45, filter: 'grayscale(1)' }}
                aria-disabled
            >
                {children}
            </div>
        </div>
    );
}

/**
 * „Sichtbar für“ of one widget (#1091): only these ioBroker users and groups see it.
 * Only with the rules per user switched on (mode "ioBroker users only" or "both"),
 * and like the view PIN only for a widget directly in a tab.
 */
function VisibilitySection({
    config,
    onConfigChange,
}: {
    config: WidgetConfig;
    onConfigChange: (c: WidgetConfig) => void;
}) {
    const t = useT();
    const mode = useAccessMode();
    const layouts = useDashboardStore((s) => s.layouts);
    const where = useMemo(() => placement(layouts, config.id), [layouts, config.id]);
    const principals = usePrincipals();
    if (!mode || mode === 'pin') return null;
    return (
        <Part title={t('wvis.title')}>
            <div className="space-y-2" data-testid="widget-visibility-editor">
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {t('wvis.intro')}
                </p>
                {where.topLevel || config.access ? (
                    <RuleChips
                        rule={config.access}
                        principals={principals}
                        emptyLabel={t('access.vis.everyone')}
                        onChange={(access) => {
                            const next = { ...config };
                            if (access) next.access = access;
                            else delete next.access;
                            onConfigChange(next);
                        }}
                    />
                ) : (
                    <UnavailableReason reason={t('wvis.notTopLevel')} />
                )}
            </div>
        </Part>
    );
}

function ViewPinSection({
    config,
    onConfigChange,
}: {
    config: WidgetConfig;
    onConfigChange: (c: WidgetConfig) => void;
}) {
    const t = useT();
    const layouts = useDashboardStore((s) => s.layouts);
    const where = useMemo(() => placement(layouts, config.id), [layouts, config.id]);
    const stored = pinStored(config);
    const on = hasPin(config);
    // A stored protection is always shown, even where a new one could not be set.
    const reason =
        stored || on
            ? undefined
            : !where.topLevel
              ? t('wpin.editor.notTopLevel')
              : where.covered
                ? t('wpin.editor.viewProtected')
                : undefined;
    const patch = (p: Partial<WidgetConfig>) => onConfigChange({ ...config, ...p });
    return (
        <Part title={t('wpin.editor.view')}>
            <div className="space-y-3" data-testid="view-pin-editor">
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {t('wpin.editor.viewIntro')}
                </p>
                <Unavailable reason={reason} className="space-y-3">
                    <PinCodeSelect
                        node={config}
                        allowNone={!on}
                        onChange={(p) =>
                            patch({
                                pin: p.pin,
                                pinCode: p.pinCode,
                                ...(p.pinCode ? {} : { pinRelock: undefined }),
                            })
                        }
                    />
                    {on && (
                        <label
                            className="flex items-center justify-between gap-2 text-xs"
                            style={{ color: 'var(--text-primary)' }}
                        >
                            <span>
                                {t('wpin.editor.keepOpen')}
                                <span className="block text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                    {t('wpin.editor.keepOpenHint')}
                                </span>
                            </span>
                            <input
                                type="checkbox"
                                checked={config.pinRelock === 'session'}
                                onChange={(e) => patch({ pinRelock: e.target.checked ? 'session' : undefined })}
                                data-testid="view-pin-keep-open"
                            />
                        </label>
                    )}
                    {on && !stored && (
                        <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('wpin.editor.pending')}
                        </p>
                    )}
                    {on && (
                        <PinRemoveButton
                            vaultKey={widgetPinKey(config.id)}
                            stored={stored}
                            onRemove={() =>
                                patch({
                                    pin: undefined,
                                    pinCode: undefined,
                                    pinRelock: undefined,
                                    pinProtected: undefined,
                                    pinLength: undefined,
                                })
                            }
                        />
                    )}
                </Unavailable>
            </div>
        </Part>
    );
}
