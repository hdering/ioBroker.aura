// „Übersicht“ on the Zugriffsschutz page (#1091): every section, tab and widget
// that is restricted in any way — a view PIN, a control PIN, a rule „Sichtbar für“ —
// in one list per layout, with what restricts it. Read-only: a click on a row opens
// the part of the page (or the editor) where that restriction is set. What the
// chosen mode does not run is shown greyed out and struck through.

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, Eye, Hand, LayoutGrid, PanelTop, Users, User } from 'lucide-react';
import type { AccessRule, DashboardLayout } from '../../../../store/dashboardStore';
import type { PopupView } from '../../../../store/popupConfigStore';
import type { WidgetConfig } from '../../../../types';
import { usePinCodeStore } from '../../../../store/pinCodeStore';
import { hasPin } from '../../../../utils/pinLock';
import { readActionPin } from '../../../../utils/actionPin';
import { hasAccessRule } from '../../../../utils/accessContent';
import type { AccessMode, AccessPrincipals } from '../../../../utils/pinApi';
import { useT, type TranslationKey } from '../../../../i18n';
import { WIDGET_BY_TYPE } from '../../../../widgetRegistry';
import { Card, IconBtn } from './pieces';
import { layoutIconNode, sectionIconNode } from './LayoutTree';
import { eachWidget, widgetViewCode } from './AccessWidgets';
import { usePrincipals } from './AccessUsers';

export type OverviewPane = 'views' | 'widgets' | 'visibility';

type Kind = 'section' | 'tab' | 'widget';

interface Entry {
    key: string;
    kind: Kind;
    label: string;
    /** Where it sits, „Bereich › Tab“, for a tab or widget. */
    path: string;
    icon?: React.ReactNode;
    /** Named PIN on the display (Sichtschutz); '' for a PIN of its own without a name. */
    viewPin?: string;
    /** Named PIN on the controls (actionPin) or the alarm keypad. */
    actionPin?: string;
    rule?: AccessRule;
    /** Pane of this page where the restriction is set. */
    pane: OverviewPane;
    link: string | null;
}

interface Group {
    key: string;
    title: string;
    icon?: React.ReactNode;
    entries: Entry[];
}

function editorLink(layoutId: string, tabId: string | undefined, widgetId?: string): string | null {
    if (!tabId) return null;
    let link = `/admin/editor?layout=${encodeURIComponent(layoutId)}&tab=${encodeURIComponent(tabId)}`;
    if (widgetId) link += `&focus=${encodeURIComponent(widgetId)}`;
    return link;
}

function actionCode(w: WidgetConfig): string | undefined {
    const o = (w.options ?? {}) as Record<string, unknown>;
    const ap = readActionPin(o.actionPin);
    if (ap?.pinCode) return ap.pinCode;
    if (w.type === 'alarm' && o.pinCheck === 'aura' && typeof o.pinCode === 'string' && o.pinCode) return o.pinCode;
    return undefined;
}

function viewPinOf(node: Parameters<typeof hasPin>[0] & { pinCode?: string }): string | undefined {
    return hasPin(node) ? (node.pinCode ?? '') : undefined;
}

function widgetEntry(
    w: WidgetConfig,
    path: string,
    link: string | null,
    label: string,
    withRule: boolean,
): Entry | null {
    const viewPin = widgetViewCode(w);
    const act = actionCode(w);
    const rule = withRule && hasAccessRule(w) ? w.access : undefined;
    if (!viewPin && !act && !rule) return null;
    return {
        key: `w:${path}:${w.id}`,
        kind: 'widget',
        label,
        path,
        viewPin,
        actionPin: act,
        rule,
        pane: rule && !viewPin && !act ? 'visibility' : 'widgets',
        link,
    };
}

/** Every restricted node, grouped by layout, then popups and group templates. */
export function restrictedNodes(
    layouts: DashboardLayout[],
    groupDefs: Record<string, WidgetConfig[]>,
    popups: PopupView[],
    labels: { popup: string; template: string; widget: (w: WidgetConfig) => string },
): Group[] {
    const groups: Group[] = [];
    for (const l of layouts) {
        const entries: Entry[] = [];
        for (const sec of l.sections) {
            const secPin = viewPinOf(sec);
            if (secPin !== undefined || hasAccessRule(sec))
                entries.push({
                    key: `s:${sec.id}`,
                    kind: 'section',
                    label: sec.name,
                    path: '',
                    icon: sectionIconNode(sec),
                    viewPin: secPin,
                    rule: hasAccessRule(sec) ? sec.access : undefined,
                    pane: secPin !== undefined ? 'views' : 'visibility',
                    link: editorLink(l.id, sec.tabs[0]?.id),
                });
            for (const tab of sec.tabs) {
                // A tab behind the section's PIN has no PIN field of its own (the page shows „covered“).
                const tabPin = secPin === undefined ? viewPinOf(tab) : undefined;
                if (tabPin !== undefined || hasAccessRule(tab))
                    entries.push({
                        key: `t:${sec.id}:${tab.id}`,
                        kind: 'tab',
                        label: tab.name,
                        path: sec.name,
                        viewPin: tabPin,
                        rule: hasAccessRule(tab) ? tab.access : undefined,
                        pane: tabPin !== undefined ? 'views' : 'visibility',
                        link: editorLink(l.id, tab.id),
                    });
                const direct = new Set((tab.widgets ?? []).map((w) => w.id));
                eachWidget(tab.widgets, (w) => {
                    // „Sichtbar für“ exists only on widgets placed directly in the tab.
                    const e = widgetEntry(
                        w,
                        `${sec.name} › ${tab.name}`,
                        editorLink(l.id, tab.id, w.id),
                        labels.widget(w),
                        direct.has(w.id),
                    );
                    if (e) entries.push(e);
                });
            }
        }
        if (entries.length) groups.push({ key: `l:${l.id}`, title: l.name, icon: layoutIconNode(l, 12), entries });
    }
    const popupEntries: Entry[] = [];
    for (const view of popups)
        eachWidget(view.widgets, (w) => {
            const e = widgetEntry(
                w,
                view.name,
                `/admin/popups/${encodeURIComponent(view.id)}`,
                labels.widget(w),
                false,
            );
            if (e) popupEntries.push(e);
        });
    if (popupEntries.length) groups.push({ key: 'popups', title: labels.popup, entries: popupEntries });
    const templateEntries: Entry[] = [];
    for (const children of Object.values(groupDefs))
        eachWidget(children, (w) => {
            const e = widgetEntry(w, '', null, labels.widget(w), false);
            if (e) templateEntries.push(e);
        });
    if (templateEntries.length) groups.push({ key: 'templates', title: labels.template, entries: templateEntries });
    return groups;
}

export function OverviewCard({
    layouts,
    groupDefs,
    popups,
    mode,
    onOpen,
}: {
    layouts: DashboardLayout[];
    groupDefs: Record<string, WidgetConfig[]>;
    popups: PopupView[];
    mode: AccessMode | null;
    onOpen: (pane: OverviewPane) => void;
}) {
    const t = useT();
    const principals = usePrincipals();
    const typeLabel = (w: WidgetConfig) => {
        const key = `widget.${w.type}`;
        const name = t(key as TranslationKey);
        return name === key ? (WIDGET_BY_TYPE[w.type]?.label ?? w.type) : name;
    };
    const groups = useMemo(
        () =>
            restrictedNodes(layouts, groupDefs, popups, {
                popup: t('access.inPopup'),
                template: t('access.inTemplate'),
                widget: (w) => w.title || typeLabel(w),
            }),
        // typeLabel only depends on t.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [layouts, groupDefs, popups, t],
    );
    const all = groups.flatMap((g) => g.entries);

    // Filters: one kind (section, tab, widget), one layout (or popups/templates),
    // one ioBroker user or group — a user also matches through the groups they are in.
    const [kind, setKind] = useState<Kind | 'all'>('all');
    const [where, setWhere] = useState('');
    const [who, setWho] = useState('');
    const matchesWho = (e: Entry) => {
        if (!who) return true;
        if (!e.rule) return false;
        const id = who.slice(who.indexOf(':') + 1);
        if (who.startsWith('group:')) return (e.rule.groups ?? []).includes(id);
        if ((e.rule.users ?? []).includes(id)) return true;
        const mine = (principals?.groups ?? []).filter((g) => g.members.includes(id)).map((g) => g.id);
        return (e.rule.groups ?? []).some((g) => mine.includes(g));
    };
    const inScope = groups.filter((g) => !where || g.key === where);
    const scoped = inScope.flatMap((g) => g.entries).filter(matchesWho);
    const count = (k: Kind | 'all') => (k === 'all' ? scoped.length : scoped.filter((e) => e.kind === k).length);
    const shown = inScope
        .map((g) => ({ ...g, entries: g.entries.filter((e) => matchesWho(e) && (kind === 'all' || e.kind === kind)) }))
        .filter((g) => g.entries.length);
    const filtered = kind !== 'all' || !!where || !!who;

    const kinds: { id: Kind | 'all'; label: string }[] = [
        { id: 'all', label: t('access.overview.all') },
        { id: 'section', label: t('access.overview.sectionsF') },
        { id: 'tab', label: t('access.overview.tabsF') },
        { id: 'widget', label: t('access.overview.widgetsF') },
    ];
    const selectCls = 'text-xs rounded-lg px-2 py-1 focus:outline-none max-w-[200px]';
    const selectStyle = {
        background: 'var(--app-bg)',
        color: 'var(--text-primary)',
        border: '1px solid var(--app-border)',
    };

    return (
        <Card
            title={t('access.overview.title')}
            padded={false}
            testId="access-overview"
            footer={t('access.overview.hint')}
        >
            <div
                className="flex flex-wrap items-center gap-2 px-4 py-3 border-b text-xs"
                style={{ color: 'var(--text-secondary)', borderColor: 'var(--app-border)' }}
                data-testid="access-overview-summary"
            >
                <div className="flex flex-wrap items-center gap-1" role="group" data-testid="access-overview-kinds">
                    {kinds.map((k) => {
                        const active = kind === k.id;
                        return (
                            <button
                                key={k.id}
                                type="button"
                                data-kind={k.id}
                                aria-pressed={active}
                                onClick={() => setKind(k.id)}
                                className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-full whitespace-nowrap"
                                style={
                                    active
                                        ? { background: 'var(--accent)', color: 'var(--accent-contrast, #fff)' }
                                        : {
                                              background: 'var(--app-bg)',
                                              color: 'var(--text-secondary)',
                                              border: '1px solid var(--app-border)',
                                          }
                                }
                            >
                                {k.label}
                                <span className="opacity-75">{count(k.id)}</span>
                            </button>
                        );
                    })}
                </div>
                {groups.length > 1 && (
                    <select
                        className={selectCls}
                        style={selectStyle}
                        value={where}
                        onChange={(ev) => setWhere(ev.target.value)}
                        data-testid="access-overview-where"
                        title={t('access.overview.whereAll')}
                    >
                        <option value="">{t('access.overview.whereAll')}</option>
                        {groups.map((g) => (
                            <option key={g.key} value={g.key}>
                                {g.title}
                            </option>
                        ))}
                    </select>
                )}
                {principals && (principals.groups.length > 0 || principals.users.length > 0) && (
                    <select
                        className={selectCls}
                        style={selectStyle}
                        value={who}
                        onChange={(ev) => setWho(ev.target.value)}
                        data-testid="access-overview-who"
                        title={t('access.overview.whoAll')}
                    >
                        <option value="">{t('access.overview.whoAll')}</option>
                        <optgroup label={t('access.overview.groupsLabel')}>
                            {principals.groups.map((g) => (
                                <option key={g.id} value={`group:${g.id}`}>
                                    {g.name}
                                </option>
                            ))}
                        </optgroup>
                        <optgroup label={t('access.overview.usersLabel')}>
                            {principals.users.map((u) => (
                                <option key={u.id} value={`user:${u.id}`}>
                                    {u.name}
                                </option>
                            ))}
                        </optgroup>
                    </select>
                )}
                {filtered && (
                    <button
                        type="button"
                        className="text-[11px] underline hover:opacity-80"
                        onClick={() => {
                            setKind('all');
                            setWhere('');
                            setWho('');
                        }}
                    >
                        {t('access.overview.reset')}
                    </button>
                )}
                <span className="ml-auto flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-1">
                        <Eye size={11} /> {t('access.overview.legendView')}
                    </span>
                    <span className="inline-flex items-center gap-1">
                        <Hand size={11} /> {t('access.overview.legendAction')}
                    </span>
                    <span className="inline-flex items-center gap-1">
                        <Users size={11} /> {t('access.overview.legendRule')}
                    </span>
                </span>
            </div>
            {who && (
                <p
                    className="px-4 py-2 text-[11px] border-b"
                    style={{ color: 'var(--text-secondary)', borderColor: 'var(--app-border)' }}
                >
                    {who.startsWith('user:') ? t('access.overview.whoUserNote') : t('access.overview.whoGroupNote')}
                </p>
            )}
            {all.length === 0 ? (
                <p className="px-4 py-3 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {t('access.overview.none')}
                </p>
            ) : shown.length === 0 ? (
                <p
                    className="px-4 py-3 text-xs"
                    style={{ color: 'var(--text-secondary)' }}
                    data-testid="access-overview-empty"
                >
                    {t('access.overview.noneFiltered')}
                </p>
            ) : (
                shown.map((g) => (
                    <div key={g.key} className="border-b last:border-b-0" style={{ borderColor: 'var(--app-border)' }}>
                        <div
                            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold"
                            style={{ color: 'var(--text-secondary)', background: 'var(--app-bg)' }}
                        >
                            {g.icon}
                            {g.title}
                            <span className="font-normal opacity-70">· {g.entries.length}</span>
                        </div>
                        {g.entries.map((e) => (
                            <OverviewRow
                                key={e.key}
                                entry={e}
                                mode={mode}
                                principals={principals}
                                onOpen={onOpen}
                                flat={kind !== 'all'}
                            />
                        ))}
                    </div>
                ))
            )}
        </Card>
    );
}

function OverviewRow({
    entry: e,
    mode,
    principals,
    onOpen,
    flat,
}: {
    entry: Entry;
    mode: AccessMode | null;
    principals: AccessPrincipals | null;
    onOpen: (pane: OverviewPane) => void;
    /** One kind only: no tree indent, the path says where it sits. */
    flat?: boolean;
}) {
    const t = useT();
    const navigate = useNavigate();
    const codes = usePinCodeStore((s) => s.codes);
    const codeName = (id: string) => (id ? (codes[id]?.name ?? t('pin.unknownCode')) : t('access.overview.ownPin'));
    const pinsOff = mode === 'iobroker';
    const rulesOff = mode === 'pin';
    const name = (kind: 'user' | 'group', id: string) =>
        (kind === 'user' ? principals?.users : principals?.groups)?.find((p) => p.id === id)?.name ?? id;

    const tag = (icon: React.ReactNode, text: React.ReactNode, off: boolean, title: string) => (
        <span
            title={off ? `${title} – ${t('access.pane.offHint')}` : title}
            className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap"
            style={
                off
                    ? {
                          background: 'var(--app-bg)',
                          color: 'var(--text-secondary)',
                          border: '1px solid var(--app-border)',
                          opacity: 0.55,
                          textDecoration: 'line-through',
                      }
                    : { background: 'color-mix(in srgb, var(--accent) 15%, transparent)', color: 'var(--accent)' }
            }
            data-off={off ? '' : undefined}
        >
            {icon}
            {text}
        </span>
    );
    const kindIcon =
        e.kind === 'section' ? (
            (e.icon ?? <PanelTop size={13} />)
        ) : e.kind === 'tab' ? (
            <PanelTop size={13} />
        ) : (
            <LayoutGrid size={12} />
        );

    return (
        <div
            className={`grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_32px] gap-x-3 gap-y-1.5 items-center pr-4 py-2 ${
                flat || e.kind === 'section' ? 'pl-4' : e.kind === 'tab' ? 'pl-8' : 'pl-12'
            }`}
            data-testid={`access-overview-${e.key}`}
        >
            <button
                type="button"
                className="flex items-center gap-2 min-w-0 text-left hover:opacity-80"
                style={{ color: 'var(--text-primary)' }}
                title={t('access.overview.open')}
                onClick={() => onOpen(e.pane)}
            >
                <span className="shrink-0" style={{ color: 'var(--text-secondary)' }}>
                    {kindIcon}
                </span>
                <span className="min-w-0">
                    <span className={`block truncate ${e.kind === 'widget' ? 'text-xs' : 'text-sm'}`}>{e.label}</span>
                    <span className="block truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {t(`access.overview.kind.${e.kind}` as TranslationKey)}
                        {e.path ? ` · ${e.path}` : ''}
                    </span>
                </span>
            </button>
            <div className="flex flex-wrap items-center gap-1.5">
                {e.viewPin !== undefined &&
                    tag(<Eye size={10} />, codeName(e.viewPin), pinsOff, t('access.overview.legendView'))}
                {e.actionPin !== undefined &&
                    tag(<Hand size={10} />, codeName(e.actionPin), false, t('access.overview.legendAction'))}
                {e.rule &&
                    [
                        ...(e.rule.groups ?? []).map((g) =>
                            tag(<Users size={10} />, name('group', g), rulesOff, t('access.overview.legendRule')),
                        ),
                        ...(e.rule.users ?? []).map((u) =>
                            tag(<User size={10} />, name('user', u), rulesOff, t('access.overview.legendRule')),
                        ),
                    ].map((node, i) => <span key={i}>{node}</span>)}
            </div>
            <div>
                {e.link && (
                    <IconBtn title={t('access.openInEditor')} onClick={() => e.link && navigate(e.link)}>
                        <ExternalLink size={13} />
                    </IconBtn>
                )}
            </div>
        </div>
    );
}
