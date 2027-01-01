// Body of the „Zugriffsschutz“ admin page (/admin/access, AdminAccess): the named
// PINs (create, rename, re-key, delete) and every section and tab of every layout
// with the PIN it uses — the one place to see what is protected by what.
//
// Two kinds of change, two paths: a PIN itself lives in the server vault and is
// changed there at once (pinCodeStore); which view uses which PIN is dashboard
// config and goes out with the normal „Speichern“.

import { useEffect, useMemo, useState } from 'react';
import { KeyRound, Layers, LayoutGrid, Plus, Trash2, Eye, Users, ListChecks, MonitorSmartphone } from 'lucide-react';
import { ScopeRow } from '../shared/ScopeRow';
import { CollapsibleRail } from '../shared/CollapsibleRail';
import { useDashboardStore, type DashboardLayout } from '../../../../store/dashboardStore';
import { useGroupDefsStore } from '../../../../store/groupDefsStore';
import { usePopupConfigStore, type PopupView } from '../../../../store/popupConfigStore';
import type { WidgetConfig } from '../../../../types';
import { usePinCodeStore, sortedCodes } from '../../../../store/pinCodeStore';
import { hasPin, sectionPinKey, tabPinKey, type PinProtected } from '../../../../utils/pinLock';
import { PinCodeSelect, PinRemoveButton, pinStored } from '../../../../components/config/PinCodeSelect';
import { useT } from '../../../../i18n';
import { Toggle } from '../shared/SettingControls';
import { Btn, Card, Chip, IconBtn, InlineEdit, inputCls, inputStyle } from './pieces';
import { layoutIconNode, sectionIconNode } from './LayoutTree';
import { WidgetsCard, eachWidget } from './AccessWidgets';
import { AccessModeCard } from './AccessMode';
import { adminToken } from '../../../../store/authStore';
import { accessAdminRead, type AccessMode, type WebLogin } from '../../../../utils/pinApi';
import { AccessUsersCards } from './AccessUsers';
import { DevicesCard, ExemptRow, useConnectedDevices, usePendingDevices, type ConnectedDevice } from './AccessExempt';
import { OverviewCard } from './AccessOverview';

interface ViewRef {
    layoutId: string;
    sectionId: string;
    tabId: string | null;
    label: string;
    /** Set for a widget that guards its controls with the PIN (options.actionPin, alarm pinCheck). */
    widgetId?: string;
}

/** Named PINs a widget uses — its own view PIN, its controls (actionPin) or the alarm's disarm. */
function widgetCodes(w: WidgetConfig): string[] {
    const o = (w.options ?? {}) as Record<string, unknown>;
    const out: string[] = [];
    const ap = o.actionPin as { pinCode?: unknown } | undefined;
    if (ap && typeof ap.pinCode === 'string' && ap.pinCode) out.push(ap.pinCode);
    // View PIN of the widget itself (Sichtschutz) — counted once even when the controls use the same PIN.
    if (hasPin(w) && w.pinCode && !out.includes(w.pinCode)) out.push(w.pinCode);
    if (w.type === 'alarm' && o.pinCheck === 'aura' && typeof o.pinCode === 'string' && o.pinCode) out.push(o.pinCode);
    return out;
}

/** Every view that puts itself behind a named PIN, by PIN id. Tabs of a protected section are covered by it. */
function viewsByCode(
    layouts: DashboardLayout[],
    groupDefs: Record<string, WidgetConfig[]>,
    popups: PopupView[],
    popupLabel: string,
): Map<string, ViewRef[]> {
    const out = new Map<string, ViewRef[]>();
    const add = (code: string | undefined, ref: ViewRef) => {
        if (!code) return;
        out.set(code, [...(out.get(code) ?? []), ref]);
    };
    const multi = layouts.length > 1;
    for (const l of layouts)
        for (const sec of l.sections) {
            const base = multi ? `${l.name} › ${sec.name}` : sec.name;
            if (hasPin(sec)) {
                add(sec.pinCode, { layoutId: l.id, sectionId: sec.id, tabId: null, label: base });
                continue;
            }
            for (const tab of sec.tabs)
                if (hasPin(tab))
                    add(tab.pinCode, {
                        layoutId: l.id,
                        sectionId: sec.id,
                        tabId: tab.id,
                        label: `${base} › ${tab.name}`,
                    });
        }
    // Widgets that ask for a PIN before they write. Inside a protected view they are
    // only visible once it is unlocked — the server still counts them on delete.
    for (const l of layouts)
        for (const sec of l.sections) {
            const base = layouts.length > 1 ? `${l.name} › ${sec.name}` : sec.name;
            for (const tab of sec.tabs)
                eachWidget(tab.widgets, (w) => {
                    for (const code of widgetCodes(w))
                        add(code, {
                            layoutId: l.id,
                            sectionId: sec.id,
                            tabId: tab.id,
                            widgetId: w.id,
                            label: `${base} › ${tab.name} › ${w.title || w.type}`,
                        });
                });
        }
    for (const view of popups)
        eachWidget(view.widgets, (w) => {
            for (const code of widgetCodes(w))
                add(code, {
                    layoutId: '',
                    sectionId: '',
                    tabId: null,
                    widgetId: `popup:${view.id}:${w.id}`,
                    label: `${popupLabel} › ${view.name} › ${w.title || w.type}`,
                });
        });
    for (const [defId, children] of Object.entries(groupDefs))
        eachWidget(children, (w) => {
            for (const code of widgetCodes(w))
                add(code, {
                    layoutId: '',
                    sectionId: '',
                    tabId: null,
                    widgetId: `${defId}:${w.id}`,
                    label: w.title || w.type,
                });
        });
    return out;
}

const CLEAR_PIN: Partial<PinProtected> = {
    pin: undefined,
    pinRelock: undefined,
    pinHideLock: undefined,
    pinShowMarkers: undefined,
    pinProtected: undefined,
    pinLength: undefined,
    pinFrom: undefined,
    pinCode: undefined,
};

type AccessPane = 'overview' | 'codes' | 'views' | 'widgets' | 'devices' | 'users' | 'visibility';
const PANES: AccessPane[] = ['overview', 'codes', 'views', 'widgets', 'devices', 'users', 'visibility'];
/** The open part survives a reload of the page, not the browser session. */
const PANE_KEY = 'aura-access-pane';

export function AccessDetail() {
    const t = useT();
    const layouts = useDashboardStore((s) => s.layouts);
    const loaded = usePinCodeStore((s) => s.loaded);
    const load = usePinCodeStore((s) => s.load);
    const connected = useConnectedDevices();
    usePendingDevices();
    const [onlyProtected, setOnlyProtected] = useState(false);
    // Which protection runs (#1091) and who this page is logged in as in ioBroker.
    const [mode, setMode] = useState<AccessMode | null>(null);
    const [login, setLogin] = useState<{ user: string | null; admin: boolean }>({ user: null, admin: false });
    const [showLocked, setShowLocked] = useState(false);
    const [web, setWeb] = useState<WebLogin | null>(null);
    useEffect(() => {
        const token = adminToken();
        if (!token) return;
        void accessAdminRead(token).then((res) => {
            if (!res) return;
            setMode(res.mode);
            setLogin(res.login);
            setShowLocked(res.showLocked);
            setWeb(res.web);
        });
    }, []);

    // Always fresh on entry — another admin tab may have changed the PINs.
    useEffect(() => {
        void load();
    }, [load]);

    const groupDefs = useGroupDefsStore((s) => s.defs);
    const popups = usePopupConfigStore((s) => s.views);
    const popupLabel = t('access.inPopup');
    const usage = useMemo(
        () => viewsByCode(layouts, groupDefs, popups, popupLabel),
        [layouts, groupDefs, popups, popupLabel],
    );

    // One part at a time instead of five cards below each other. The parts of the
    // protection the chosen mode does not run are greyed out and locked; what they
    // hold stays stored for a switch back.
    const pinsOff = mode === 'iobroker';
    const usersOff = mode === 'pin';
    const [pane, setPane] = useState<AccessPane>(() => {
        try {
            const kept = sessionStorage.getItem(PANE_KEY) as AccessPane | null;
            if (kept && PANES.includes(kept)) return kept;
        } catch {
            /* storage blocked */
        }
        return 'overview';
    });
    const choose = (p: AccessPane) => {
        setPane(p);
        try {
            sessionStorage.setItem(PANE_KEY, p);
        } catch {
            /* storage blocked */
        }
    };
    const panes: {
        id: AccessPane;
        label: string;
        icon: typeof KeyRound;
        off: boolean;
        group: 'top' | 'pin' | 'users';
    }[] = [
        { id: 'overview', label: t('access.pane.overview'), icon: ListChecks, off: false, group: 'top' },
        { id: 'codes', label: t('access.pane.codes'), icon: KeyRound, off: false, group: 'pin' },
        { id: 'views', label: t('access.pane.views'), icon: Layers, off: pinsOff, group: 'pin' },
        { id: 'widgets', label: t('access.pane.widgets'), icon: LayoutGrid, off: false, group: 'pin' },
        { id: 'devices', label: t('access.devices'), icon: MonitorSmartphone, off: false, group: 'pin' },
        { id: 'users', label: t('access.pane.users'), icon: Users, off: usersOff, group: 'users' },
        { id: 'visibility', label: t('access.pane.visibility'), icon: Eye, off: usersOff, group: 'users' },
    ];
    const current = panes.find((p) => p.id === pane) ?? panes[0];
    const paneRow = (p: (typeof panes)[number]) => {
        const Icon = p.icon;
        return (
            <div key={p.id} data-aura-access-pane={p.id} data-off={p.off ? '' : undefined}>
                <ScopeRow
                    active={p.id === pane}
                    onClick={() => choose(p.id)}
                    label={p.label}
                    sub={p.off ? t('access.pane.offHint') : undefined}
                    iconNode={<Icon size={13} />}
                    buttonProps={{ style: p.off ? { opacity: 0.5 } : undefined }}
                />
            </div>
        );
    };
    const railHeading = (text: string) => (
        <p
            className="px-2.5 pt-2 pb-1 text-[10px] uppercase tracking-widest font-semibold"
            style={{ color: 'var(--text-secondary)' }}
        >
            {text}
        </p>
    );
    const off = panes.find((p) => p.id === pane)?.off ?? false;
    const offNote = pane === 'views' ? t('access.mode.pinInactive') : off ? t('access.mode.usersInactive') : '';

    return (
        <div className="space-y-3" data-testid="access-detail">
            <AccessModeCard
                mode={mode}
                login={login}
                onChange={setMode}
                showLocked={showLocked}
                onShowLocked={setShowLocked}
                web={web}
            />

            <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-4">
                <CollapsibleRail
                    testId="access-rail"
                    title={t('access.title')}
                    current={
                        <>
                            <current.icon size={13} />
                            <span className="truncate">{current.label}</span>
                        </>
                    }
                >
                    {panes.filter((p) => p.group === 'top').map(paneRow)}
                    {railHeading(t('access.rail.pins'))}
                    {panes.filter((p) => p.group === 'pin').map(paneRow)}
                    {railHeading(t('access.rail.users'))}
                    {panes.filter((p) => p.group === 'users').map(paneRow)}
                </CollapsibleRail>
                <div className="min-w-0 space-y-3">
                    {!loaded && (pane === 'codes' || pane === 'views' || pane === 'widgets' || pane === 'devices') && (
                        <p className="text-xs" style={{ color: 'var(--accent-red)' }}>
                            {t('pin.codesUnavailable')}
                        </p>
                    )}

                    {off && (
                        <p
                            className="text-xs rounded-xl px-4 py-2"
                            style={{
                                color: 'var(--text-primary)',
                                background: 'var(--accent-yellow)14',
                                border: '1px solid var(--accent-yellow)55',
                            }}
                            data-aura-pane-off
                        >
                            {offNote}
                        </p>
                    )}
                    {pane === 'widgets' && pinsOff && (
                        <p className="text-xs px-1" style={{ color: 'var(--text-secondary)' }}>
                            {t('access.mode.widgetPinInactive')}
                        </p>
                    )}

                    <div
                        ref={(el) => {
                            if (el) el.inert = off;
                        }}
                        style={off ? { opacity: 0.45, filter: 'grayscale(1)' } : undefined}
                        aria-disabled={off || undefined}
                    >
                        {pane === 'overview' && (
                            <OverviewCard
                                layouts={layouts}
                                groupDefs={groupDefs}
                                popups={popups}
                                mode={mode}
                                onOpen={choose}
                            />
                        )}
                        {pane === 'codes' && <CodesCard usage={usage} mode={mode} connected={connected} />}
                        {pane === 'devices' && <DevicesCard connected={connected} />}
                        {pane === 'views' && (
                            <Card
                                title={t('access.views')}
                                padded={false}
                                testId="access-views"
                                actions={
                                    <label
                                        className="flex items-center gap-2 text-xs cursor-pointer"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {t('access.onlyProtected')}
                                        <Toggle value={onlyProtected} onChange={setOnlyProtected} />
                                    </label>
                                }
                                footer={t('access.saveHint')}
                            >
                                <div
                                    className="hidden md:grid grid-cols-[minmax(0,1fr)_220px_96px_96px_32px] gap-3 px-4 py-2 text-[10px] uppercase tracking-widest font-semibold border-b"
                                    style={{ color: 'var(--text-secondary)', borderColor: 'var(--app-border)' }}
                                >
                                    <span>{t('access.colView')}</span>
                                    <span>{t('access.colPin')}</span>
                                    <span>{t('access.colKeepOpen')}</span>
                                    <span>{t('access.colLock')}</span>
                                    <span />
                                </div>
                                {layouts.map((l) => (
                                    <LayoutRows key={l.id} layout={l} onlyProtected={onlyProtected} />
                                ))}
                            </Card>
                        )}
                        {pane === 'widgets' && <WidgetsCard layouts={layouts} groupDefs={groupDefs} popups={popups} />}
                        {pane === 'users' && <AccessUsersCards show="users" />}
                        {pane === 'visibility' && <AccessUsersCards show="visibility" />}
                    </div>
                </div>
            </div>
        </div>
    );
}

// ── named PINs ────────────────────────────────────────────────────────────────

function CodesCard({
    usage,
    mode,
    connected,
}: {
    usage: Map<string, ViewRef[]>;
    mode: AccessMode | null;
    connected: ConnectedDevice[];
}) {
    const t = useT();
    const codes = usePinCodeStore((s) => s.codes);
    const loaded = usePinCodeStore((s) => s.loaded);
    const save = usePinCodeStore((s) => s.save);
    const [adding, setAdding] = useState(false);
    const [name, setName] = useState('');
    const [digits, setDigits] = useState('');
    const [error, setError] = useState('');
    const list = sortedCodes(codes);

    const create = async () => {
        if (digits.length < 4) {
            setError(t('pin.tooShort'));
            return;
        }
        const res = await save({ name: name.trim() || t('pin.field'), pin: digits });
        if (!res.ok) {
            setError(res.reason === 'tooShort' ? t('pin.tooShort') : t('pin.saveFailed'));
            return;
        }
        setAdding(false);
        setName('');
        setDigits('');
        setError('');
    };

    return (
        <Card
            title={t('access.codes')}
            testId="access-codes"
            actions={
                <Btn small variant="primary" disabled={!loaded} onClick={() => setAdding((v) => !v)}>
                    <Plus size={13} /> {t('access.newCode')}
                </Btn>
            }
        >
            {adding && (
                <div className="flex flex-col sm:flex-row gap-2" data-testid="access-new-code">
                    <input
                        className={inputCls}
                        style={inputStyle}
                        placeholder={t('pin.newName')}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                    />
                    <input
                        className={inputCls}
                        style={inputStyle}
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder={t('pin.newDigits')}
                        value={digits}
                        onChange={(e) => setDigits(e.target.value.replace(/\D/g, ''))}
                        onKeyDown={(e) => e.key === 'Enter' && void create()}
                    />
                    <Btn variant="primary" onClick={() => void create()}>
                        {t('pin.create')}
                    </Btn>
                </div>
            )}
            {error && (
                <p className="text-xs" style={{ color: 'var(--accent-red)' }}>
                    {error}
                </p>
            )}
            {loaded && list.length === 0 && !adding && (
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {t('access.noCodes')}
                </p>
            )}
            {list.map(([id, c]) => (
                <CodeRow
                    key={id}
                    id={id}
                    name={c.name}
                    len={c.len}
                    users={usage.get(id) ?? []}
                    mode={mode}
                    connected={connected}
                />
            ))}
        </Card>
    );
}

function CodeRow({
    id,
    name,
    len,
    users,
    mode,
    connected,
}: {
    id: string;
    name: string;
    len?: number;
    users: ViewRef[];
    mode: AccessMode | null;
    connected: ConnectedDevice[];
}) {
    const t = useT();
    const save = usePinCodeStore((s) => s.save);
    const remove = usePinCodeStore((s) => s.remove);
    const [rekey, setRekey] = useState(false);
    const [digits, setDigits] = useState('');
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

    const commitPin = async () => {
        if (digits.length < 4) {
            setMsg({ ok: false, text: t('pin.tooShort') });
            return;
        }
        const res = await save({ id, pin: digits });
        setMsg(res.ok ? { ok: true, text: t('access.changed') } : { ok: false, text: t('pin.saveFailed') });
        if (res.ok) {
            setRekey(false);
            setDigits('');
        }
    };

    return (
        <div
            className="rounded-xl px-3 py-2.5 space-y-2"
            style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
            data-testid={`access-code-${id}`}
        >
            <div className="flex flex-wrap items-center gap-2">
                <KeyRound size={14} style={{ color: 'var(--text-secondary)' }} />
                <div className="flex-1 min-w-[140px]">
                    <InlineEdit value={name} onCommit={(v) => v.trim() && void save({ id, name: v.trim() })} />
                </div>
                {len ? (
                    <span className="text-xs tracking-widest" style={{ color: 'var(--text-secondary)' }}>
                        {'•'.repeat(len)}
                    </span>
                ) : null}
                <Btn small onClick={() => setRekey((v) => !v)}>
                    {t('access.changePin')}
                </Btn>
                <IconBtn
                    title={users.length ? t('access.deleteInUse') : t('access.delete')}
                    disabled={users.length > 0}
                    muted={users.length > 0}
                    onClick={() =>
                        void remove(id).then(
                            (res) => res === 'inUse' && setMsg({ ok: false, text: t('access.deleteInUse') }),
                        )
                    }
                >
                    <Trash2 size={13} />
                </IconBtn>
            </div>
            {rekey && (
                <div className="flex gap-2">
                    <input
                        className={inputCls}
                        style={inputStyle}
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder={t('access.newDigits')}
                        value={digits}
                        onChange={(e) => setDigits(e.target.value.replace(/\D/g, ''))}
                        onKeyDown={(e) => e.key === 'Enter' && void commitPin()}
                    />
                    <Btn variant="primary" onClick={() => void commitPin()}>
                        {t('common.save')}
                    </Btn>
                </div>
            )}
            {msg && (
                <p className="text-xs" style={{ color: msg.ok ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                    {msg.text}
                </p>
            )}
            <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {t('access.usedBy')}:
                </span>
                {users.length ? (
                    users.map((u) => (
                        <Chip key={`${u.sectionId}:${u.tabId ?? ''}:${u.widgetId ?? ''}`} tone="accent">
                            {u.label}
                        </Chip>
                    ))
                ) : (
                    <Chip>{t('access.unused')}</Chip>
                )}
            </div>
            <ExemptRow
                id={id}
                mode={mode}
                connected={connected}
                onError={() => setMsg({ ok: false, text: t('pin.saveFailed') })}
            />
        </div>
    );
}

// ── sections and tabs ─────────────────────────────────────────────────────────

function LayoutRows({ layout, onlyProtected }: { layout: DashboardLayout; onlyProtected: boolean }) {
    const t = useT();
    const sections = layout.sections.filter(
        (sec) => !onlyProtected || hasPin(sec) || sec.tabs.some((tab) => hasPin(tab)),
    );
    if (!sections.length) return null;
    return (
        <div className="border-b last:border-b-0" style={{ borderColor: 'var(--app-border)' }}>
            <div
                className="flex items-center gap-2 px-4 py-2 text-xs font-semibold"
                style={{ color: 'var(--text-secondary)', background: 'var(--app-bg)' }}
            >
                {layoutIconNode(layout, 12)}
                {layout.name}
            </div>
            {sections.map((sec) => {
                const secLocked = hasPin(sec);
                return (
                    <div key={sec.id}>
                        <ViewRow
                            layoutId={layout.id}
                            sectionId={sec.id}
                            tabId={null}
                            node={sec}
                            label={sec.name}
                            icon={sectionIconNode(sec)}
                        />
                        {sec.tabs
                            .filter((tab) => secLocked || !onlyProtected || hasPin(tab))
                            .map((tab) =>
                                secLocked ? (
                                    <div
                                        key={tab.id}
                                        className="flex items-center gap-2 pl-10 pr-4 py-1.5 text-xs"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        <span className="truncate">{tab.name}</span>
                                        <span className="opacity-70">– {t('access.covered')}</span>
                                    </div>
                                ) : (
                                    <ViewRow
                                        key={tab.id}
                                        layoutId={layout.id}
                                        sectionId={sec.id}
                                        tabId={tab.id}
                                        node={tab}
                                        label={tab.name}
                                        indent
                                    />
                                ),
                            )}
                    </div>
                );
            })}
        </div>
    );
}

function ViewRow({
    layoutId,
    sectionId,
    tabId,
    node,
    label,
    icon,
    indent,
}: {
    layoutId: string;
    sectionId: string;
    tabId: string | null;
    node: PinProtected;
    label: string;
    icon?: React.ReactNode;
    indent?: boolean;
}) {
    const t = useT();
    const patch = useDashboardStore((s) => s.patchPinView);
    const set = (p: Partial<PinProtected>) => patch(layoutId, sectionId, tabId, p);
    const locked = hasPin(node);
    const vaultKey = tabId ? tabPinKey(sectionId, tabId) : sectionPinKey(sectionId);
    return (
        <div
            className={`grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_220px_96px_96px_32px] gap-x-3 gap-y-1.5 items-center pr-4 py-2 ${indent ? 'pl-10' : 'pl-4'}`}
            data-testid={`access-row-${vaultKey}`}
        >
            <div className="flex items-center gap-2 min-w-0 text-sm" style={{ color: 'var(--text-primary)' }}>
                {icon}
                <span className="truncate">{label}</span>
            </div>
            <PinCodeSelect node={node} onChange={set} inTable />
            {locked ? (
                <>
                    <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                        <Toggle
                            value={node.pinRelock === 'session'}
                            onChange={(v) => set({ pinRelock: v ? 'session' : undefined })}
                        />
                        <span className="md:hidden">{t('access.colKeepOpen')}</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                        <Toggle
                            value={node.pinHideLock !== true}
                            onChange={(v) => set({ pinHideLock: v ? undefined : true })}
                        />
                        <span className="md:hidden">{t('access.colLock')}</span>
                    </label>
                    <div>
                        <PinRemoveButton
                            vaultKey={vaultKey}
                            stored={pinStored(node)}
                            onRemove={() => set(CLEAR_PIN)}
                            compact
                        />
                    </div>
                </>
            ) : (
                <span className="hidden md:block md:col-span-3" />
            )}
        </div>
    );
}
