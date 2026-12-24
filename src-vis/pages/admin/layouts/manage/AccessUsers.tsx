// „Zugriffsschutz“, second half (#1091): visibility per ioBroker user and group.
//
// „Benutzer und Gruppen“ lists ioBroker's groups and users, each in a card of
// its own, with the start layout and the read-only switch; those live in the adapter's vault and are
// saved at once (like the named PINs), not with „Speichern“ — in a state any
// socket client could lift its own read-only. „Sichtbar für“ is the rule of each
// section and tab; that is dashboard config and goes out with the normal save,
// where the adapter takes restricted views out of the socket-readable state.

import { useEffect, useMemo, useState } from 'react';
import { LayoutGrid, Lock, Users, User, X } from 'lucide-react';
import type { WidgetConfig } from '../../../../types';
import { useDashboardStore, type AccessRule, type DashboardLayout } from '../../../../store/dashboardStore';
import { adminToken } from '../../../../store/authStore';
import {
    accessAdminRead,
    accessSettingsSave,
    type AccessPrincipals,
    type AccessSettings,
} from '../../../../utils/pinApi';
import { hasAccessRule } from '../../../../utils/accessContent';
import { useT } from '../../../../i18n';
import { Toggle } from '../shared/SettingControls';
import { Card, Chip, inputCls, inputStyle } from './pieces';
import { layoutIconNode, sectionIconNode } from './LayoutTree';

const ADMIN_GROUP = 'administrator';

/** `show`: the card of „Benutzer und Gruppen“ or of „Sichtbar für“ (the Zugriffsschutz tabs). */
export function AccessUsersCards({ show }: { show: 'users' | 'visibility' }) {
    const t = useT();
    const layouts = useDashboardStore((s) => s.layouts);
    const [principals, setPrincipals] = useState<AccessPrincipals | null>(null);
    const [settings, setSettings] = useState<AccessSettings>({});
    const [failed, setFailed] = useState(false);
    const [saveError, setSaveError] = useState(false);

    useEffect(() => {
        const token = adminToken();
        if (!token) {
            setFailed(true);
            return;
        }
        void accessAdminRead(token).then((res) => {
            if (!res) {
                setFailed(true);
                return;
            }
            setPrincipals(res.principals);
            setSettings(res.settings);
        });
    }, []);

    const update = (key: string, patch: { startLayout?: string; readOnly?: boolean }) => {
        const next: AccessSettings = { ...settings, [key]: { ...settings[key], ...patch } };
        const e = next[key];
        if (!e.startLayout) delete e.startLayout;
        if (!e.readOnly) delete e.readOnly;
        if (!Object.keys(e).length) delete next[key];
        setSettings(next);
        const token = adminToken();
        if (!token) {
            setSaveError(true);
            return;
        }
        void accessSettingsSave(token, next).then((saved) => {
            setSaveError(!saved);
            if (saved) setSettings(saved);
        });
    };

    if (show === 'visibility') return <VisibilityCard layouts={layouts} principals={principals} />;
    return (
        <div className="space-y-4" data-testid="access-users">
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {t('access.users.intro')}
            </p>
            {failed && (
                <p className="text-xs" style={{ color: 'var(--accent-red)' }}>
                    {t('access.users.unavailable')}
                </p>
            )}
            {saveError && (
                <p className="text-xs" style={{ color: 'var(--accent-red)' }}>
                    {t('access.users.saveFailed')}
                </p>
            )}
            {principals && (
                <>
                    <Card
                        title={`${t('access.users.groupsTitle')} (${principals.groups.length})`}
                        padded={false}
                        testId="access-groups"
                    >
                        <PrincipalRows
                            kind="group"
                            principals={principals}
                            settings={settings}
                            layouts={layouts}
                            onChange={update}
                        />
                    </Card>
                    <Card
                        title={`${t('access.users.usersTitle')} (${principals.users.length})`}
                        padded={false}
                        testId="access-users-list"
                        footer={t('access.users.startHint')}
                    >
                        <PrincipalRows
                            kind="user"
                            principals={principals}
                            settings={settings}
                            layouts={layouts}
                            onChange={update}
                        />
                    </Card>
                </>
            )}
        </div>
    );
}

// ── users and groups ─────────────────────────────────────────────────────────

function PrincipalRows({
    kind,
    principals,
    settings,
    layouts,
    onChange,
}: {
    kind: 'group' | 'user';
    principals: AccessPrincipals;
    settings: AccessSettings;
    layouts: DashboardLayout[];
    onChange: (key: string, patch: { startLayout?: string; readOnly?: boolean }) => void;
}) {
    const t = useT();
    const groupsOf = (user: string) => principals.groups.filter((g) => g.members.includes(user));
    const userName = (id: string) => principals.users.find((u) => u.id === id)?.name ?? id;
    const rows =
        kind === 'group'
            ? principals.groups.map((g) => ({
                  key: `group:${g.id}`,
                  name: g.name,
                  id: g.id,
                  admin: g.id === ADMIN_GROUP,
                  aclReadOnly: !g.stateWrite && g.id !== ADMIN_GROUP,
                  related: g.members.map(userName),
              }))
            : principals.users.map((u) => {
                  const mine = groupsOf(u.id);
                  const admin = u.id === 'admin' || mine.some((g) => g.id === ADMIN_GROUP);
                  return {
                      key: `user:${u.id}`,
                      name: u.name,
                      id: u.id,
                      admin,
                      aclReadOnly: !admin && !mine.some((g) => g.stateWrite),
                      related: mine.map((g) => g.name),
                  };
              });
    if (!rows.length)
        return (
            <p className="px-4 py-3 text-xs" style={{ color: 'var(--text-secondary)' }}>
                {kind === 'group' ? t('access.users.noGroups') : t('access.users.noUsers')}
            </p>
        );
    return (
        <div>
            <div
                className="hidden md:grid grid-cols-[minmax(0,1fr)_200px_96px] gap-3 px-4 py-2 text-[10px] uppercase tracking-widest font-semibold border-b"
                style={{ color: 'var(--text-secondary)', borderColor: 'var(--app-border)' }}
            >
                <span>{t('access.users.colName')}</span>
                <span>{t('access.users.colStart')}</span>
                <span>{t('access.users.colReadOnly')}</span>
            </div>
            {rows.map((r) => {
                const s = settings[r.key] ?? {};
                return (
                    <div
                        key={r.key}
                        className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_200px_96px] gap-x-3 gap-y-1.5 items-center px-4 py-2"
                        data-testid={`access-principal-${r.key}`}
                    >
                        <div className="min-w-0">
                            <div
                                className="flex flex-wrap items-center gap-2 min-w-0 text-sm"
                                style={{ color: 'var(--text-primary)' }}
                            >
                                {kind === 'group' ? <Users size={14} /> : <User size={14} />}
                                <span className="truncate">{r.name}</span>
                                {r.name !== r.id && (
                                    <span className="text-[11px] font-mono" style={{ color: 'var(--text-secondary)' }}>
                                        {r.id}
                                    </span>
                                )}
                                {r.admin && <Chip tone="ok">{t('access.users.admin')}</Chip>}
                                {r.aclReadOnly && (
                                    <Chip title={t('access.users.aclReadOnly')}>
                                        <Lock size={10} /> {t('access.users.aclReadOnly')}
                                    </Chip>
                                )}
                            </div>
                            <p
                                className="text-[11px] mt-0.5 truncate"
                                style={{ color: 'var(--text-secondary)' }}
                                data-related
                            >
                                {kind === 'group'
                                    ? r.related.length
                                        ? `${t('access.users.members')}: ${r.related.join(', ')}`
                                        : t('access.users.noMembers')
                                    : r.related.length
                                      ? `${t('access.users.memberOf')}: ${r.related.join(', ')}`
                                      : t('access.users.noGroup')}
                            </p>
                        </div>
                        <select
                            className={inputCls}
                            style={inputStyle}
                            value={s.startLayout ?? ''}
                            onChange={(e) => onChange(r.key, { startLayout: e.target.value || undefined })}
                        >
                            <option value="">{t('access.users.startDefault')}</option>
                            {layouts.map((l) => (
                                <option key={l.id} value={l.id}>
                                    {l.name}
                                </option>
                            ))}
                        </select>
                        <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {r.admin ? (
                                <span>–</span>
                            ) : (
                                <Toggle
                                    value={s.readOnly === true || r.aclReadOnly}
                                    onChange={(v) => !r.aclReadOnly && onChange(r.key, { readOnly: v })}
                                />
                            )}
                            <span className="md:hidden">{t('access.users.colReadOnly')}</span>
                        </label>
                    </div>
                );
            })}
        </div>
    );
}

// ── visibility of sections and tabs ──────────────────────────────────────────

function VisibilityCard({ layouts, principals }: { layouts: DashboardLayout[]; principals: AccessPrincipals | null }) {
    const t = useT();
    const [onlyRestricted, setOnlyRestricted] = useState(false);
    return (
        <Card
            title={t('access.vis.title')}
            padded={false}
            testId="access-visibility"
            actions={
                <label
                    className="flex items-center gap-2 text-xs cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                >
                    {t('access.vis.onlyRestricted')}
                    <Toggle value={onlyRestricted} onChange={setOnlyRestricted} />
                </label>
            }
            footer={t('access.saveHint')}
        >
            <p
                className="px-4 py-3 text-xs border-b"
                style={{ color: 'var(--text-secondary)', borderColor: 'var(--app-border)' }}
            >
                {t('access.vis.intro')}
            </p>
            {layouts.map((l) => {
                const sections = l.sections.filter(
                    (sec) =>
                        !onlyRestricted ||
                        hasAccessRule(sec) ||
                        sec.tabs.some((tab) => hasAccessRule(tab) || (tab.widgets ?? []).some(hasAccessRule)),
                );
                if (!sections.length) return null;
                return (
                    <div key={l.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--app-border)' }}>
                        <div
                            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold"
                            style={{ color: 'var(--text-secondary)', background: 'var(--app-bg)' }}
                        >
                            {layoutIconNode(l, 12)}
                            {l.name}
                        </div>
                        {sections.map((sec) => (
                            <div key={sec.id}>
                                <RuleRow
                                    layoutId={l.id}
                                    sectionId={sec.id}
                                    tabId={null}
                                    label={sec.name}
                                    icon={sectionIconNode(sec)}
                                    rule={sec.access}
                                    principals={principals}
                                />
                                {sec.tabs
                                    .filter(
                                        (tab) =>
                                            !onlyRestricted ||
                                            hasAccessRule(tab) ||
                                            hasAccessRule(sec) ||
                                            (tab.widgets ?? []).some(hasAccessRule),
                                    )
                                    .map((tab) => (
                                        <div key={tab.id}>
                                            <RuleRow
                                                layoutId={l.id}
                                                sectionId={sec.id}
                                                tabId={tab.id}
                                                label={tab.name}
                                                rule={tab.access}
                                                principals={principals}
                                                inRestricted={hasAccessRule(sec)}
                                                indent
                                            />
                                            {(tab.widgets ?? []).filter(hasAccessRule).map((w) => (
                                                <WidgetRuleRow
                                                    key={w.id}
                                                    layoutId={l.id}
                                                    tabId={tab.id}
                                                    widget={w}
                                                    principals={principals}
                                                />
                                            ))}
                                        </div>
                                    ))}
                            </div>
                        ))}
                    </div>
                );
            })}
        </Card>
    );
}

/** ioBroker's users and groups for the rule chips; read once per page and shared. */
let principalsCache: Promise<AccessPrincipals | null> | null = null;
export function usePrincipals(): AccessPrincipals | null {
    const [p, setP] = useState<AccessPrincipals | null>(null);
    useEffect(() => {
        const token = adminToken();
        if (!token) return;
        if (!principalsCache)
            principalsCache = accessAdminRead(token).then((r) => {
                if (!r) principalsCache = null;
                return r?.principals ?? null;
            });
        let alive = true;
        void principalsCache.then((v) => alive && setP(v));
        return () => {
            alive = false;
        };
    }, []);
    return p;
}

/**
 * The chips of one rule — who may see a node — with the picker to add more. Used
 * for sections and tabs here and for a single widget in its dialog.
 */
export function RuleChips({
    rule,
    principals,
    onChange,
    emptyLabel,
}: {
    rule: AccessRule | undefined;
    principals: AccessPrincipals | null;
    onChange: (rule: AccessRule | undefined) => void;
    emptyLabel: string;
}) {
    const t = useT();
    const users = rule?.users ?? [];
    const groups = rule?.groups ?? [];
    const set = (next: AccessRule) => {
        const clean: AccessRule = {};
        if (next.users?.length) clean.users = [...new Set(next.users)].sort();
        if (next.groups?.length) clean.groups = [...new Set(next.groups)].sort();
        onChange(clean.users || clean.groups ? clean : undefined);
    };
    const names = useMemo(() => {
        const m = new Map<string, string>();
        for (const u of principals?.users ?? []) m.set(`user:${u.id}`, u.name);
        for (const g of principals?.groups ?? []) m.set(`group:${g.id}`, g.name);
        return m;
    }, [principals]);
    const options = [
        ...(principals?.groups ?? [])
            .filter((g) => !groups.includes(g.id))
            .map((g) => ({ key: `group:${g.id}`, name: g.name })),
        ...(principals?.users ?? [])
            .filter((u) => !users.includes(u.id))
            .map((u) => ({ key: `user:${u.id}`, name: u.name })),
    ];
    const add = (key: string) => {
        const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
        if (kind === 'group') set({ users, groups: [...groups, id] });
        else set({ users: [...users, id], groups });
    };
    const chip = (kind: 'user' | 'group', id: string) => (
        <span
            key={`${kind}:${id}`}
            className="inline-flex items-center gap-1 text-[11px] font-medium pl-2 pr-1 py-0.5 rounded-full"
            style={{ background: 'color-mix(in srgb, var(--accent) 15%, transparent)', color: 'var(--accent)' }}
        >
            {kind === 'group' ? <Users size={10} /> : <User size={10} />}
            {names.get(`${kind}:${id}`) ?? id}
            <button
                type="button"
                title={t('access.vis.remove')}
                className="hover:opacity-70"
                onClick={() =>
                    kind === 'group'
                        ? set({ users, groups: groups.filter((g) => g !== id) })
                        : set({ users: users.filter((u) => u !== id), groups })
                }
            >
                <X size={11} />
            </button>
        </span>
    );
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            {groups.map((g) => chip('group', g))}
            {users.map((u) => chip('user', u))}
            {!users.length && !groups.length && <Chip>{emptyLabel}</Chip>}
            {options.length > 0 && (
                <select
                    className="text-xs rounded-lg px-2 py-1 focus:outline-none"
                    style={inputStyle}
                    value=""
                    onChange={(e) => e.target.value && add(e.target.value)}
                >
                    <option value="">{t('access.vis.add')}</option>
                    {options.map((o) => (
                        <option key={o.key} value={o.key}>
                            {o.name}
                        </option>
                    ))}
                </select>
            )}
        </div>
    );
}

/** A widget with a rule of its own (#1091), set in its dialog; editable here too. */
function WidgetRuleRow({
    layoutId,
    tabId,
    widget,
    principals,
}: {
    layoutId: string;
    tabId: string;
    widget: WidgetConfig;
    principals: AccessPrincipals | null;
}) {
    const t = useT();
    const update = useDashboardStore((s) => s.updateWidgetInLayoutTab);
    return (
        <div
            className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-x-3 gap-y-1.5 items-center pr-4 py-1.5 pl-16"
            data-testid={`access-rule-widget-${widget.id}`}
        >
            <div className="flex items-center gap-2 min-w-0 text-xs" style={{ color: 'var(--text-secondary)' }}>
                <LayoutGrid size={12} className="shrink-0" />
                <span className="truncate">{widget.title || widget.type}</span>
            </div>
            <RuleChips
                rule={widget.access}
                principals={principals}
                onChange={(access) => update(layoutId, tabId, widget.id, { access })}
                emptyLabel={t('access.vis.everyone')}
            />
        </div>
    );
}

function RuleRow({
    layoutId,
    sectionId,
    tabId,
    label,
    icon,
    rule,
    principals,
    inRestricted,
    indent,
}: {
    layoutId: string;
    sectionId: string;
    tabId: string | null;
    label: string;
    icon?: React.ReactNode;
    rule: AccessRule | undefined;
    principals: AccessPrincipals | null;
    inRestricted?: boolean;
    indent?: boolean;
}) {
    const t = useT();
    const patch = useDashboardStore((s) => s.patchPinView);
    const vaultKey = tabId ? `tab:${sectionId}:${tabId}` : `section:${sectionId}`;
    return (
        <div
            className={`grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-x-3 gap-y-1.5 items-center pr-4 py-2 ${indent ? 'pl-10' : 'pl-4'}`}
            data-testid={`access-rule-${vaultKey}`}
        >
            <div className="flex items-center gap-2 min-w-0 text-sm" style={{ color: 'var(--text-primary)' }}>
                {icon}
                <span className="truncate">{label}</span>
            </div>
            <RuleChips
                rule={rule}
                principals={principals}
                onChange={(access) => patch(layoutId, sectionId, tabId, { access })}
                emptyLabel={inRestricted ? t('access.vis.inSection') : t('access.vis.everyone')}
            />
        </div>
    );
}
