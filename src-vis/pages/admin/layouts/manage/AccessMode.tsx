// „Zugriffsschutz“, the switch on top (#1091): which protection runs.
//
// „Nur PIN“ is Aura as it always was — admin PIN, view PINs; the rules per
// ioBroker user stay stored but do not apply. „Nur ioBroker-Benutzer“ is the
// ioBroker login alone: the backend only for the group administrator, view PINs
// open by themselves for every logged-in user. „Beides“ runs both. Action PINs
// work in every mode. The mode lives in the adapter's vault and is applied
// there; this card only shows it and switches it.

import { useState } from 'react';
import { AlertTriangle, KeyRound, ShieldCheck, Users } from 'lucide-react';
import { adminToken, loadAdminStatus, useAuthStore } from '../../../../store/authStore';
import { accessModeSave, accessShowLockedSave, type AccessMode, type WebLogin } from '../../../../utils/pinApi';
import { Toggle } from '../shared/SettingControls';
import { useT } from '../../../../i18n';
import { Btn } from './pieces';

const MODES: { id: AccessMode; icon: typeof KeyRound }[] = [
    { id: 'pin', icon: KeyRound },
    { id: 'iobroker', icon: Users },
    { id: 'both', icon: ShieldCheck },
];

export function AccessModeCard({
    mode,
    login,
    onChange,
    showLocked,
    onShowLocked,
    web,
}: {
    /** null while the adapter has not answered. */
    mode: AccessMode | null;
    login: { user: string | null; admin: boolean };
    onChange: (mode: AccessMode) => void;
    /** Restricted views drawn with a padlock instead of left out. */
    showLocked: boolean;
    onShowLocked: (value: boolean) => void;
    /** The web instance of /aura/; null while unknown (no hint then). */
    web: WebLogin | null;
}) {
    const t = useT();
    const [lockErr, setLockErr] = useState(false);
    const saveShowLocked = async (value: boolean) => {
        setLockErr(false);
        const token = adminToken();
        const saved = token ? await accessShowLockedSave(token, value) : null;
        if (saved === null) setLockErr(true);
        else onShowLocked(saved);
    };
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const apply = async (next: AccessMode) => {
        setError('');
        const token = adminToken();
        if (!token) {
            setError(t('access.mode.failed'));
            return;
        }
        setBusy(true);
        const res = await accessModeSave(token, next);
        setBusy(false);
        setConfirming(false);
        if (!res.ok) {
            setError(t(res.reason === 'login' ? 'access.mode.needLogin' : 'access.mode.failed'));
            return;
        }
        // "ioBroker users only" ends the PIN session: carry on with the one of the login.
        if (res.session) useAuthStore.getState().setSession(res.session);
        onChange(res.mode);
        // The sidebar names the ioBroker user in "ioBroker users only".
        void loadAdminStatus();
    };

    const pick = (next: AccessMode) => {
        if (busy || next === mode) return;
        if (next === 'iobroker') {
            setConfirming(true);
            return;
        }
        void apply(next);
    };

    return (
        <div
            data-testid="access-mode"
            className="rounded-xl px-4 py-3 space-y-2"
            style={{ background: 'var(--app-surface)', border: '1px solid var(--app-border)' }}
        >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span
                    className="text-xs font-semibold uppercase tracking-widest"
                    style={{ color: 'var(--text-secondary)' }}
                    title={t('access.mode.intro')}
                >
                    {t('access.mode.title')}
                </span>
                <div
                    className="inline-flex rounded-lg p-0.5"
                    style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                    role="radiogroup"
                    aria-label={t('access.mode.title')}
                >
                    {MODES.map(({ id, icon: Icon }) => {
                        const active = mode === id;
                        const blocked = id === 'iobroker' && !login.admin && mode !== 'iobroker';
                        return (
                            <button
                                key={id}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                disabled={busy || mode === null || blocked}
                                onClick={() => pick(id)}
                                data-aura-access-mode={id}
                                title={t(`access.mode.${id}.desc`)}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed"
                                style={{
                                    background: active ? 'var(--accent)' : 'transparent',
                                    color: active ? '#fff' : 'var(--text-primary)',
                                    opacity: blocked ? 0.45 : 1,
                                }}
                            >
                                <Icon size={13} />
                                {t(`access.mode.${id}`)}
                            </button>
                        );
                    })}
                </div>
            </div>

            {mode && (
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }} data-aura-access-mode-now>
                    {t(`access.mode.${mode}.now`)}
                </p>
            )}
            {mode && web && !web.auth && <WebLoginHint mode={mode} web={web} />}
            {mode && mode !== 'pin' && (
                <div className="flex items-start gap-3 pt-1" data-aura-show-locked>
                    <Toggle value={showLocked} onChange={(v) => void saveShowLocked(v)} />
                    <div className="min-w-0">
                        <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {t('access.showLocked.label')}
                        </p>
                        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {t('access.showLocked.desc')}
                        </p>
                        {lockErr && (
                            <p className="text-xs" style={{ color: 'var(--accent-red)' }}>
                                {t('access.showLocked.failed')}
                            </p>
                        )}
                    </div>
                </div>
            )}
            {!login.admin && mode !== 'iobroker' && (
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {login.user ? t('access.mode.iobNotAdmin', { user: login.user }) : t('access.mode.iobNoLogin')}
                </p>
            )}

            {confirming && (
                <div
                    className="rounded-xl p-3 space-y-2"
                    style={{ background: 'var(--accent-yellow)14', border: '1px solid var(--accent-yellow)55' }}
                    data-aura-access-mode-confirm
                >
                    <p className="text-xs" style={{ color: 'var(--text-primary)' }}>
                        {t('access.mode.confirm', { user: login.user ?? '' })}
                    </p>
                    <div className="flex gap-2">
                        <Btn small variant="primary" disabled={busy} onClick={() => void apply('iobroker')}>
                            {t('access.mode.confirmYes')}
                        </Btn>
                        <Btn small variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
                            {t('access.mode.confirmNo')}
                        </Btn>
                    </div>
                </div>
            )}
            {error && (
                <p className="text-xs" style={{ color: 'var(--accent-red)' }}>
                    {error}
                </p>
            )}
        </div>
    );
}

/**
 * Without a login at the web instance every viewer is anonymous: the rules per
 * ioBroker user then hide what they restrict from everybody, and „Nur
 * ioBroker-Benutzer“ opens the backend to nobody. A hint, not a lock — the rules
 * may well be set up before the login is switched on.
 */
function WebLoginHint({ mode, web }: { mode: AccessMode; web: WebLogin }) {
    const t = useT();
    const id = web.instance ?? '';
    const why = !web.instance
        ? t('access.web.noInstance')
        : !web.found
          ? t('access.web.missing', { id })
          : t('access.web.noAuth', { id });
    const fix = !web.instance || !web.found ? t('access.web.fixInstance') : t('access.web.fixAuth', { id });
    if (mode === 'pin')
        return (
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }} data-aura-web-login-hint="pin">
                {why} {t('access.web.effect.pin')}
            </p>
        );
    return (
        <div
            className="flex items-start gap-2 rounded-lg px-3 py-2 text-xs"
            style={{
                background: 'color-mix(in srgb, var(--accent-yellow) 12%, transparent)',
                border: '1px solid color-mix(in srgb, var(--accent-yellow) 45%, transparent)',
                color: 'var(--text-primary)',
            }}
            data-aura-web-login-hint={mode}
        >
            <AlertTriangle size={14} className="shrink-0 mt-px" style={{ color: 'var(--accent-yellow)' }} />
            <p>
                <span className="font-semibold">{why}</span> {t(`access.web.effect.${mode}`)} {fix}
            </p>
        </div>
    );
}
