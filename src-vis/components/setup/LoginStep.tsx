// Start assistant, step „Anmeldung“ (#1091): how people get into AURA — the
// protection mode of „Zugriffsschutz“ in plain words, with where and how one
// logs in afterwards. The mode is applied with „Übernehmen“ like the rest.

import { AlertTriangle, CheckCircle2, KeyRound, LogIn, ShieldCheck, Users } from 'lucide-react';
import type { AccessMode, WebLogin } from '../../utils/pinApi';
import type { TranslationKey } from '../../i18n/de';
import type { T } from './setupDraft';
import { Heading, Label, choiceStyle } from './setupUi';

/** What the adapter said about the protection; null = not reachable. */
export interface AccessInfo {
    mode: AccessMode;
    login: { user: string | null; admin: boolean };
    web: WebLogin | null;
}

const MODES: { id: AccessMode; icon: typeof KeyRound }[] = [
    { id: 'pin', icon: KeyRound },
    { id: 'both', icon: ShieldCheck },
    { id: 'iobroker', icon: Users },
];

/** Address of AURA behind the web instance, on the host this page was opened on. */
export function webAuraUrl(web: WebLogin | null): string | null {
    if (!web?.found || !web.port) return null;
    return `${web.secure ? 'https' : 'http'}://${location.hostname}:${web.port}/aura/`;
}

export function LoginStep({
    t,
    access,
    choice,
    setChoice,
}: {
    t: T;
    /** undefined while loading. */
    access: AccessInfo | null | undefined;
    choice: AccessMode | null;
    setChoice: (m: AccessMode) => void;
}) {
    const web = access?.web ?? null;
    const login = access?.login ?? { user: null, admin: false };
    const url = webAuraUrl(web);
    const webOk = !!web?.auth;
    const mode = choice ?? access?.mode ?? 'pin';
    return (
        <div data-aura-setup-login>
            <Heading title={t('setup.login.title')} text={t('setup.login.text')} />
            {access === null && (
                <p className="text-xs mb-3" style={{ color: 'var(--accent-red)' }} data-aura-setup-login-unavailable>
                    {t('setup.login.unavailable')}
                </p>
            )}
            <div className="grid md:grid-cols-3 gap-2">
                {MODES.map(({ id, icon: Icon }) => {
                    const blocked = !access || (id === 'iobroker' && !login.admin && access.mode !== 'iobroker');
                    return (
                        <button
                            key={id}
                            type="button"
                            data-aura-setup-access={id}
                            disabled={blocked}
                            onClick={() => setChoice(id)}
                            className="flex flex-col items-start gap-1.5 p-3 rounded-xl text-left disabled:cursor-not-allowed"
                            style={{ ...choiceStyle(mode === id), opacity: blocked ? 0.5 : 1 }}
                        >
                            <Icon size={20} style={{ color: 'var(--accent)' }} />
                            <span className="text-sm font-medium">
                                {t(`access.mode.${id}` as TranslationKey)}
                                {id === 'pin' && (
                                    <span className="text-xs font-normal" style={{ color: 'var(--text-secondary)' }}>
                                        {' '}
                                        · {t('setup.login.recommended')}
                                    </span>
                                )}
                            </span>
                            <span className="text-xs leading-snug" style={{ color: 'var(--text-secondary)' }}>
                                {t(`setup.login.${id}.hint` as TranslationKey)}
                            </span>
                        </button>
                    );
                })}
            </div>
            {access && !login.admin && access.mode !== 'iobroker' && (
                <p className="text-xs mt-2" style={{ color: 'var(--text-secondary)' }}>
                    {login.user ? t('access.mode.iobNotAdmin', { user: login.user }) : t('access.mode.iobNoLogin')}
                </p>
            )}

            <Label>{t('setup.login.how')}</Label>
            <ul className="text-sm space-y-2" style={{ color: 'var(--text-primary)' }} data-aura-setup-login-how={mode}>
                {mode !== 'iobroker' && (
                    <HowRow icon={<KeyRound size={15} />}>
                        {t('setup.login.how.pinBackend', { url: `${location.origin}${location.pathname}#/admin` })}
                    </HowRow>
                )}
                {mode === 'pin' && <HowRow icon={<LogIn size={15} />}>{t('setup.login.how.pinFrontend')}</HowRow>}
                {mode !== 'pin' && (
                    <>
                        <HowRow icon={<LogIn size={15} />}>
                            {url ? (
                                <>
                                    {t('setup.login.how.webAt')}{' '}
                                    <a
                                        href={url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="font-mono hover:underline"
                                        style={{ color: 'var(--accent)' }}
                                    >
                                        {url}
                                    </a>
                                    {'. '}
                                    {t('setup.login.how.webLogin')}
                                </>
                            ) : (
                                t('setup.login.how.webNoUrl')
                            )}
                        </HowRow>
                        <HowRow icon={<Users size={15} />}>
                            {mode === 'iobroker' ? t('setup.login.how.iobBackend') : t('setup.login.how.bothBackend')}
                        </HowRow>
                    </>
                )}
            </ul>

            {mode !== 'pin' && access && (
                <div
                    className="flex items-start gap-2 rounded-lg px-3 py-2 text-xs mt-4"
                    style={
                        webOk
                            ? { background: 'var(--app-bg)', border: '1px solid var(--app-border)' }
                            : {
                                  background: 'color-mix(in srgb, var(--accent-yellow) 12%, transparent)',
                                  border: '1px solid color-mix(in srgb, var(--accent-yellow) 45%, transparent)',
                              }
                    }
                    data-aura-setup-web={webOk ? 'ok' : 'missing'}
                >
                    {webOk ? (
                        <CheckCircle2 size={14} className="shrink-0 mt-px" style={{ color: 'var(--accent-green)' }} />
                    ) : (
                        <AlertTriangle size={14} className="shrink-0 mt-px" style={{ color: 'var(--accent-yellow)' }} />
                    )}
                    <p style={{ color: 'var(--text-primary)' }}>
                        {webOk ? t('setup.login.webOk', { id: web?.instance ?? '' }) : <WebMissing t={t} web={web} />}
                    </p>
                </div>
            )}
            <p className="text-xs mt-4" style={{ color: 'var(--text-secondary)' }}>
                {t('setup.login.later')}
            </p>
        </div>
    );
}

function HowRow({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
    return (
        <li className="flex items-start gap-2">
            <span className="shrink-0 mt-0.5" style={{ color: 'var(--accent)' }}>
                {icon}
            </span>
            <span className="min-w-0" style={{ overflowWrap: 'anywhere' }}>
                {children}
            </span>
        </li>
    );
}

function WebMissing({ t, web }: { t: T; web: WebLogin | null }) {
    const id = web?.instance ?? '';
    const why = !web?.instance
        ? t('access.web.noInstance')
        : !web.found
          ? t('access.web.missing', { id })
          : t('access.web.noAuth', { id });
    const fix = !web?.instance || !web.found ? t('access.web.fixInstance') : t('access.web.fixAuth', { id });
    return (
        <>
            <span className="font-semibold">{why}</span> {fix}
        </>
    );
}
