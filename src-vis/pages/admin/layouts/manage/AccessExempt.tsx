// „Zugriffsschutz“, exemptions from a named PIN (#1100).
//
// „Vertraute Geräte“ lists the browsers that prove themselves with a cookie of
// their own, picked from the connected devices (Einstellungen › Verbundene Geräte); „Ausgenommen“ on each PIN names the devices, ioBroker groups and users
// that are not asked for it. Both live in the server vault and apply at once, like
// the PINs themselves — not with „Speichern“.

import { useEffect, useMemo, useState } from 'react';
import { MonitorSmartphone, Trash2, User, Users, X } from 'lucide-react';
import { usePinCodeStore, sortedCodes } from '../../../../store/pinCodeStore';
import { useConnectionStore } from '../../../../store/connectionStore';
import type { AccessMode, PinExempt } from '../../../../utils/pinApi';
import { useClientList } from '../../../../hooks/useClientList';
import { useT } from '../../../../i18n';
import { usePrincipals } from './AccessUsers';
import { Card, Chip, IconBtn, InlineEdit, inputStyle } from './pieces';

type Kind = 'device' | 'group' | 'user';
const FIELD = { device: 'devices', group: 'groups', user: 'users' } as const;
const ICON = { device: MonitorSmartphone, group: Users, user: User } as const;
const KINDS: Kind[] = ['device', 'group', 'user'];

const when = (ms: number) => new Date(ms).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });

export interface ConnectedDevice {
    clientId: string;
    name: string;
    label: string;
    /** This very browser: trusted at once, without waiting for its next visit. */
    own: boolean;
}

/** The connected devices that are not trusted yet: this browser first, then the latest visitor. */
export function useConnectedDevices(): ConnectedDevice[] {
    const t = useT();
    const clients = useClientList(true);
    const ownId = useConnectionStore((s) => s.clientId);
    const ownName = useConnectionStore((s) => s.clientName);
    const devices = usePinCodeStore((s) => s.devices);
    const thisDevice = usePinCodeStore((s) => s.thisDevice);
    return useMemo(() => {
        const trusted = new Set(
            Object.values(devices)
                .filter((d) => d.pending !== 'expired')
                .map((d) => d.client),
        );
        const own = clients.find((c) => c.clientId === ownId) ?? {
            clientId: ownId,
            name: ownName || ownId.slice(0, 8),
        };
        const others = clients.filter((c) => c.clientId !== ownId && !trusted.has(c.clientId));
        const names = others.map((c) => c.name);
        return [
            ...(thisDevice ? [] : [{ ...own, own: true, label: `${own.name} (${t('access.devices.this')})` }]),
            ...others.map((c) => ({
                ...c,
                own: false,
                // Unnamed devices share their browser's name: the id and the last visit tell them apart.
                label: [
                    names.filter((n) => n === c.name).length > 1 ? `${c.name} (${c.clientId.slice(0, 8)})` : c.name,
                    c.lastSeen && t('access.devices.seen', { date: when(c.lastSeen) }),
                ]
                    .filter(Boolean)
                    .join(' – '),
            })),
        ];
    }, [clients, devices, ownId, ownName, thisDevice, t]);
}

/** While a picked device has not been back yet, look every few seconds. */
export function usePendingDevices(): void {
    const waiting = usePinCodeStore((s) => Object.values(s.devices).some((d) => d.pending === 'waiting'));
    const load = usePinCodeStore((s) => s.load);
    useEffect(() => {
        if (!waiting) return;
        const timer = globalThis.setInterval(() => void load(), 5000);
        return () => clearInterval(timer);
    }, [waiting, load]);
}

/** „Ausgenommen“ of one PIN: chips plus the picker to add a device, group or user. */
export function ExemptRow({
    id,
    mode,
    connected,
    onError,
}: {
    id: string;
    mode: AccessMode | null;
    connected: ConnectedDevice[];
    onError: () => void;
}) {
    const t = useT();
    const exempt = usePinCodeStore((s) => s.codes[id]?.exempt);
    const devices = usePinCodeStore((s) => s.devices);
    const save = usePinCodeStore((s) => s.save);
    const trust = usePinCodeStore((s) => s.trustDevice);
    const principals = usePrincipals();
    const [busy, setBusy] = useState(false);
    // "PIN only" knows no ioBroker users: their entries stay stored but do nothing.
    const usersOff = mode === 'pin';

    const all = useMemo(
        () => ({
            device: Object.entries(devices).map(([did, d]) => ({
                id: did,
                name: d.pending ? `${d.name} (${t(`access.devices.${d.pending}`)})` : d.name,
            })),
            group: (principals?.groups ?? []).map((g) => ({ id: g.id, name: g.name })),
            user: (principals?.users ?? []).map((u) => ({ id: u.id, name: u.name })),
        }),
        [devices, principals, t],
    );
    const listOf = (k: Kind) => exempt?.[FIELD[k]] ?? [];
    const write = async (k: Kind, ids: string[]) => {
        const next: PinExempt = { devices: listOf('device'), groups: listOf('group'), users: listOf('user') };
        next[FIELD[k]] = ids;
        setBusy(true);
        const res = await save({ id, exempt: next });
        setBusy(false);
        if (!res.ok) onError();
    };
    const add = async (key: string) => {
        const k = key.slice(0, key.indexOf(':'));
        const value = key.slice(key.indexOf(':') + 1);
        if (k !== 'client') return write(k as Kind, [...listOf(k as Kind), value]);
        // A connected device: trust it first, then put it on the list.
        const c = connected.find((x) => x.clientId === value);
        if (!c) return;
        setBusy(true);
        const did = await trust(c.name, c.own ? undefined : c.clientId);
        setBusy(false);
        if (!did) return onError();
        await write('device', [...listOf('device').filter((x) => x !== did), did]);
    };
    const heading = {
        device: t('access.devices'),
        group: t('access.users.groupsTitle'),
        user: t('access.users.usersTitle'),
    };
    const none = KINDS.every((k) => !listOf(k).length);

    return (
        <div className="flex flex-wrap items-center gap-1.5" data-testid={`access-exempt-${id}`}>
            <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {t('access.exempt')}:
            </span>
            {none && <Chip>{t('access.exempt.none')}</Chip>}
            {KINDS.flatMap((k) =>
                listOf(k).map((x) => {
                    const Icon = ICON[k];
                    const off = usersOff && k !== 'device';
                    return (
                        <span
                            key={`${k}:${x}`}
                            data-exempt={`${k}:${x}`}
                            data-off={off ? '' : undefined}
                            title={off ? t('access.pane.offHint') : undefined}
                            className="inline-flex items-center gap-1 text-[11px] font-medium pl-2 pr-1 py-0.5 rounded-full"
                            style={{
                                background: 'color-mix(in srgb, var(--accent) 15%, transparent)',
                                color: 'var(--accent)',
                                opacity: off ? 0.5 : undefined,
                                textDecoration: off ? 'line-through' : undefined,
                            }}
                        >
                            <Icon size={10} />
                            {all[k].find((o) => o.id === x)?.name ?? x}
                            <button
                                type="button"
                                title={t('access.vis.remove')}
                                className="hover:opacity-70"
                                disabled={busy}
                                onClick={() =>
                                    void write(
                                        k,
                                        listOf(k).filter((v) => v !== x),
                                    )
                                }
                            >
                                <X size={11} />
                            </button>
                        </span>
                    );
                }),
            )}
            <select
                className="text-xs rounded-lg px-2 py-1 focus:outline-none"
                style={inputStyle}
                value=""
                disabled={busy}
                aria-label={t('access.exempt.add')}
                onChange={(e) => e.target.value && void add(e.target.value)}
            >
                <option value="">{t('access.exempt.add')}</option>
                {!!connected.length && (
                    <optgroup label={t('settings.clients.title')}>
                        {connected.map((c) => (
                            <option key={c.clientId} value={`client:${c.clientId}`}>
                                {c.label}
                            </option>
                        ))}
                    </optgroup>
                )}
                {KINDS.map((k) => {
                    const off = usersOff && k !== 'device';
                    const free = all[k].filter((o) => !listOf(k).includes(o.id));
                    return (
                        <optgroup key={k} label={off ? `${heading[k]} – ${t('access.exempt.usersOff')}` : heading[k]}>
                            {free.map((o) => (
                                <option key={o.id} value={`${k}:${o.id}`} disabled={off}>
                                    {o.name}
                                </option>
                            ))}
                            {k === 'device' && !all.device.length && (
                                <option disabled>{t('access.devices.none')}</option>
                            )}
                        </optgroup>
                    );
                })}
            </select>
        </div>
    );
}

/** „Vertraute Geräte“: pick a connected device, rename, revoke. */
export function DevicesCard({ connected }: { connected: ConnectedDevice[] }) {
    const t = useT();
    const devices = usePinCodeStore((s) => s.devices);
    const codes = usePinCodeStore((s) => s.codes);
    const thisDevice = usePinCodeStore((s) => s.thisDevice);
    const loaded = usePinCodeStore((s) => s.loaded);
    const trust = usePinCodeStore((s) => s.trustDevice);
    const rename = usePinCodeStore((s) => s.renameDevice);
    const revoke = usePinCodeStore((s) => s.revokeDevice);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const run = async (job: Promise<unknown>) => {
        setBusy(true);
        setFailed(!(await job));
        setBusy(false);
    };
    const add = (clientId: string) => {
        const c = connected.find((x) => x.clientId === clientId);
        if (c) void run(trust(c.name, c.own ? undefined : c.clientId));
    };
    const list = Object.entries(devices).sort(([, a], [, b]) => a.name.localeCompare(b.name));
    const day = (ms?: number) => (ms ? new Date(ms).toLocaleDateString() : '–');

    return (
        <Card title={t('access.devices')} testId="access-devices" footer={t('access.devices.hint')}>
            <select
                className="w-full text-sm rounded-lg px-3 py-2 focus:outline-none"
                style={inputStyle}
                value=""
                disabled={!loaded || busy || !connected.length}
                aria-label={t('access.devices.add')}
                onChange={(e) => add(e.target.value)}
            >
                <option value="">{t(connected.length ? 'access.devices.add' : 'access.devices.allTrusted')}</option>
                {connected.map((c) => (
                    <option key={c.clientId} value={c.clientId}>
                        {c.label}
                    </option>
                ))}
            </select>
            {failed && (
                <p className="text-xs" style={{ color: 'var(--accent-red)' }}>
                    {t('access.devices.failed')}
                </p>
            )}
            {loaded && !list.length && (
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {t('access.devices.none')}
                </p>
            )}
            {list.map(([id, d]) => {
                const pins = sortedCodes(codes).filter(([, c]) => c.exempt?.devices?.includes(id));
                return (
                    <div
                        key={id}
                        className="rounded-xl px-3 py-2.5 space-y-2"
                        style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                        data-testid={`access-device-${id}`}
                    >
                        <div className="flex flex-wrap items-center gap-2">
                            <MonitorSmartphone size={14} style={{ color: 'var(--text-secondary)' }} />
                            <div className="flex-1 min-w-[140px]">
                                <InlineEdit value={d.name} onCommit={(v) => void run(rename(id, v))} />
                            </div>
                            {id === thisDevice && <Chip tone="ok">{t('access.devices.this')}</Chip>}
                            {d.pending ? (
                                <Chip>{t(`access.devices.${d.pending}`)}</Chip>
                            ) : (
                                <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                    {t('access.devices.seen', { date: day(d.lastSeen) })}
                                </span>
                            )}
                            <IconBtn
                                title={t('access.devices.revoke')}
                                disabled={busy}
                                onClick={() => void run(revoke(id))}
                            >
                                <Trash2 size={13} />
                            </IconBtn>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                {t('access.devices.pins')}:
                            </span>
                            {pins.length ? (
                                pins.map(([cid, c]) => (
                                    <Chip key={cid} tone="accent">
                                        {c.name}
                                    </Chip>
                                ))
                            ) : (
                                <Chip>{t('access.devices.noPins')}</Chip>
                            )}
                        </div>
                    </div>
                );
            })}
        </Card>
    );
}
