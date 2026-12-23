// „Zugriffsschutz“, the switch on top (#1091): which protection runs.
//
// „Nur PIN“ is Aura as it always was — admin PIN, view PINs; the rules per
// ioBroker user stay stored but do not apply. „Nur ioBroker-Benutzer“ is the
// ioBroker login alone: the backend only for the group administrator, view PINs
// open by themselves for every logged-in user. „Beides“ runs both. Action PINs
// work in every mode. The mode lives in the adapter's vault and is applied
// there; this card only shows it and switches it.

import { useState } from 'react';
import { KeyRound, ShieldCheck, Users } from 'lucide-react';
import { adminToken, useAuthStore } from '../../../../store/authStore';
import { accessModeSave, type AccessMode } from '../../../../utils/pinApi';
import { useT } from '../../../../i18n';
import { Btn, Card } from './pieces';

const MODES: { id: AccessMode; icon: typeof KeyRound }[] = [
    { id: 'pin', icon: KeyRound },
    { id: 'iobroker', icon: Users },
    { id: 'both', icon: ShieldCheck },
];

export function AccessModeCard({
    mode,
    login,
    onChange,
}: {
    /** null while the adapter has not answered. */
    mode: AccessMode | null;
    login: { user: string | null; admin: boolean };
    onChange: (mode: AccessMode) => void;
}) {
    const t = useT();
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
        <Card title={t('access.mode.title')} testId="access-mode">
            <p className="text-xs mb-3" style={{ color: 'var(--text-secondary)' }}>
                {t('access.mode.intro')}
            </p>
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t('access.mode.title')}>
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
                            className="text-left rounded-xl p-3 transition-opacity hover:opacity-90 disabled:cursor-not-allowed"
                            style={{
                                background: active ? 'var(--accent)1a' : 'var(--app-bg)',
                                border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                                opacity: blocked ? 0.5 : 1,
                            }}
                        >
                            <span
                                className="flex items-center gap-2 text-sm font-semibold"
                                style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}
                            >
                                <Icon size={15} />
                                {t(`access.mode.${id}`)}
                            </span>
                            <span className="block text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                                {t(`access.mode.${id}.desc`)}
                            </span>
                        </button>
                    );
                })}
            </div>

            {mode && (
                <p className="text-xs mt-3" style={{ color: 'var(--text-primary)' }} data-aura-access-mode-now>
                    <strong>{t('access.mode.now')}</strong> {t(`access.mode.${mode}.now`)}
                </p>
            )}
            {!login.admin && mode !== 'iobroker' && (
                <p className="text-xs mt-2" style={{ color: 'var(--text-secondary)' }}>
                    {login.user ? t('access.mode.iobNotAdmin', { user: login.user }) : t('access.mode.iobNoLogin')}
                </p>
            )}

            {confirming && (
                <div
                    className="mt-3 rounded-xl p-3 space-y-2"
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
                <p className="text-xs mt-2" style={{ color: 'var(--accent-red)' }}>
                    {error}
                </p>
            )}
        </Card>
    );
}
