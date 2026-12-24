import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    Tablet,
    Smartphone,
    Monitor,
    MonitorSmartphone,
    ChevronLeft,
    ChevronRight,
    Ruler,
    Check,
    Sparkles,
    ExternalLink,
    Zap,
    SlidersHorizontal,
} from 'lucide-react';
import { ConfigModal } from '../config/ConfigModal';
import { useConfigStore } from '../../store/configStore';
import { useThemeStore, type BrightnessSource } from '../../store/themeStore';
import { useDashboardStore } from '../../store/dashboardStore';
import { useAdminPrefsStore } from '../../store/adminPrefsStore';
import { useGlobalSettingsStore } from '../../store/globalSettingsStore';
import { useSetupWizardStore, type SetupWizardMode } from '../../store/setupWizardStore';
import { historyGroup } from '../../store/editHistory';
import { THEMES, getTheme, type Theme } from '../../themes';
import { slugify } from '../../utils/slugify';
import { docsUrl } from '../../utils/docsUrl';
import { deriveHeaderItems } from '../../utils/menuItems';
import { formatNum } from '../../utils/formatValue';
import type { TranslationKey } from '../../i18n/de';
import {
    defaultLayoutName,
    initialDraft,
    makeT,
    recommendedGrid,
    type DeviceKind,
    type Draft,
    type Lang,
    type T,
    type WizardPath,
} from './setupDraft';
import { Heading, Label, Hint, ChoiceCard, Pill, choiceStyle, fieldStyle } from './setupUi';
import { GridStep, HeaderStep, MenuStep, NavStep, NumbersStep, RasterStep, TabBarStep, WidthStep } from './DesignSteps';
import { LoginStep, type AccessInfo } from './LoginStep';
import { adminToken, loadAdminStatus, useAuthStore } from '../../store/authStore';
import { accessAdminRead, accessModeSave, type AccessMode } from '../../utils/pinApi';

type StepId =
    | 'welcome'
    | 'device'
    | 'raster'
    | 'width'
    | 'grid'
    | 'look'
    | 'header'
    | 'menu'
    | 'tabbar'
    | 'nav'
    | 'numbers'
    | 'layout'
    | 'login'
    | 'done';

/** Design steps of the detailed path, in order: frame first (grid), then the bars, then details. */
const DESIGN_STEPS: StepId[] = ['raster', 'width', 'grid', 'look', 'header', 'menu', 'tabbar', 'nav', 'numbers'];

function stepsFor(mode: SetupWizardMode, path: WizardPath): StepId[] {
    if (mode === 'design') return [...DESIGN_STEPS, 'done'];
    if (path === 'quick') return ['welcome', 'device', 'grid', 'look', 'layout', 'login', 'done'];
    return ['welcome', 'device', ...DESIGN_STEPS, 'layout', 'login', 'done'];
}

/** Sizes in CSS pixels (what the browser reports), not panel pixels. */
const SIZE_PRESETS: Record<DeviceKind, { w: number; h: number; label: string }[]> = {
    wall: [
        { w: 1280, h: 800, label: '10″ Android' },
        { w: 1024, h: 768, label: 'iPad' },
        { w: 1180, h: 820, label: 'iPad Air' },
        { w: 1920, h: 1200, label: 'Full HD+' },
    ],
    phone: [
        { w: 390, h: 844, label: 'iPhone' },
        { w: 412, h: 915, label: 'Android' },
        { w: 360, h: 800, label: 'Android S' },
    ],
    pc: [
        { w: 1920, h: 1080, label: 'Full HD' },
        { w: 1536, h: 864, label: 'Laptop' },
        { w: 2560, h: 1440, label: 'WQHD' },
    ],
    mixed: [
        { w: 1280, h: 800, label: '10″ Android' },
        { w: 1024, h: 768, label: 'iPad' },
        { w: 1920, h: 1080, label: 'Full HD' },
    ],
};

const FONT_SCALES = [
    { v: 1, key: 'setup.look.fontNormal' },
    { v: 1.15, key: 'setup.look.fontLarger' },
    { v: 1.3, key: 'setup.look.fontLarge' },
] as const satisfies readonly { v: number; key: TranslationKey }[];

/**
 * Writes the draft. Only what differs from the start values is touched where a setting is
 * more than a plain value (header clock, section menu), so a quick run never rewrites them.
 */
function applyDesign(d: Draft, start: Draft): void {
    const cfg = useConfigStore.getState();
    const fe = cfg.frontend;
    cfg.updateFrontend({
        tabletBreakpoint: d.tabletBreakpoint,
        tabletCols: d.tabletCols,
        mobileCols: d.mobileCols,
        mobileBreakpoint: d.mobileBreakpoint,
        landscapeCols: d.landscapeCols,
        flowFill: d.flowFill,
        gridRowHeight: d.rowHeight,
        gridSnapX: d.snapX,
        gridGap: d.gap,
        widgetPadding: d.padding,
        gridWidthMode: d.widthMode,
        gridCenter: d.center,
        gridHeightMode: d.heightMode,
        fontScale: d.fontScale,
        controlScale: d.controlScale,
        showHeader: d.showHeader,
        headerTitle: d.headerTitle,
        showMessageBell: d.showBell,
        showConnectionBadge: d.showConnection,
        tabBar: {
            ...(fe.tabBar ?? {}),
            position: d.tabPosition,
            indicatorStyle: d.tabStyle,
            tabsAlignment: d.tabAlign,
            height: d.tabHeight,
        },
        swipeNavEnabled: d.swipe !== 'off',
        swipeNavHorizontal: d.swipe === 'off' ? fe.swipeNavHorizontal : d.swipe,
        idleReturnEnabled: d.idleReturn,
        idleReturnDelay: d.idleDelay,
    });
    if (d.headerClock !== start.headerClock) {
        const items = deriveHeaderItems(fe);
        cfg.updateFrontend({
            headerItems: d.headerClock
                ? [
                      ...items,
                      {
                          id: `clock-${Date.now().toString(36)}`,
                          type: 'clock',
                          position: 'right',
                          clockDisplay: 'time',
                      },
                  ]
                : items.filter((i) => i.type !== 'clock'),
        });
    }
    if (d.menu !== start.menu) {
        if (d.menu === 'off') cfg.updateFrontend({ layoutDrawerEnabled: false });
        else if (d.menu === 'left' || d.menu === 'right')
            cfg.updateFrontend({
                layoutDrawerEnabled: true,
                layoutDrawerPlacement: 'sidebar',
                layoutDrawerSidebarSide: d.menu,
            });
        else if (d.menu === 'button')
            cfg.updateFrontend({
                layoutDrawerEnabled: true,
                // A hamburger in the tab bar is a menu button too — keep it there.
                layoutDrawerPlacement: fe.layoutDrawerPlacement === 'tabbar' ? 'tabbar' : 'floating',
            });
        else cfg.updateFrontend({ layoutDrawerEnabled: true, layoutDrawerPlacement: d.menu });
    }
    const gs = useGlobalSettingsStore.getState();
    gs.setDefaultDecimals(d.decimals);
    gs.setNumberFormat(d.numberFormat);
    const th = useThemeStore.getState();
    if (d.brightness === 'browser') {
        th.applyThemePreset(d.darkThemeId);
        th.setBrowserLightThemeId(d.lightThemeId);
        th.setBrowserDarkThemeId(d.darkThemeId);
    } else {
        th.applyThemePreset(d.themeId);
    }
    th.setBrightnessSource(d.brightness);
}

/**
 * Start assistant (first setup): walks through the settings of the docs page
 * "Erste Schritte" and ends in the page assistant — quickly, or through every design
 * setting with a drawn preview. Opened as the design assistant (Frontend-Design) it shows
 * only the design steps. Everything stays a draft until "Übernehmen".
 */
export function SetupWizard({ save }: { save: () => void }) {
    const open = useSetupWizardStore((s) => s.open);
    const mode = useSetupWizardStore((s) => s.mode);
    if (!open) return null;
    return <SetupWizardDialog key={mode} mode={mode} save={save} />;
}

function SetupWizardDialog({ save, mode }: { save: () => void; mode: SetupWizardMode }) {
    const navigate = useNavigate();
    const closeWizard = useSetupWizardStore((s) => s.closeWizard);
    const [start] = useState<Draft>(() => initialDraft(mode));
    const [draft, setDraft] = useState<Draft>(start);
    const [stepIdx, setStepIdx] = useState(0);
    const [nameTouched, setNameTouched] = useState(false);
    const t = useMemo(() => makeT(draft.language), [draft.language]);
    const steps = stepsFor(mode, draft.path);
    const step = steps[stepIdx];
    const patch = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));
    const design = mode === 'design';
    const existing = design;
    const title = design ? t('setup.designTitle') : t('setup.title');
    // „Anmeldung“: the protection mode, read from the adapter; switched with „Übernehmen“.
    const [access, setAccess] = useState<AccessInfo | null | undefined>(undefined);
    const [accessChoice, setAccessChoice] = useState<AccessMode | null>(null);
    const [applyError, setApplyError] = useState('');
    const [applying, setApplying] = useState(false);
    useEffect(() => {
        if (design) return;
        const token = adminToken();
        if (!token) {
            setAccess(null);
            return;
        }
        void accessAdminRead(token).then((res) =>
            setAccess(res ? { mode: res.mode, login: res.login, web: res.web } : null),
        );
    }, [design]);
    const accessTarget = access && accessChoice && accessChoice !== access.mode ? accessChoice : null;

    const setLanguage = (language: Lang) =>
        setDraft((d) => ({
            ...d,
            language,
            layoutName: nameTouched ? d.layoutName : defaultLayoutName(d.device, makeT(language)),
        }));

    const setDevice = (device: DeviceKind) =>
        setDraft((d) => {
            const preset = SIZE_PRESETS[device][0];
            return {
                ...d,
                device,
                width: preset.w,
                height: preset.h,
                ...recommendedGrid(device),
                layoutName: nameTouched ? d.layoutName : defaultLayoutName(device, t),
            };
        });

    const markDone = () => useConfigStore.getState().updateFrontend({ setupWizardDone: true });

    const skip = () => {
        markDone();
        save();
        closeWizard();
    };

    const apply = async () => {
        // The mode first: it can be refused (login gone), and then nothing else is applied yet.
        if (accessTarget) {
            const token = adminToken();
            setApplying(true);
            setApplyError('');
            const res = token ? await accessModeSave(token, accessTarget) : null;
            setApplying(false);
            if (!res || !res.ok) {
                setApplyError(
                    t(res && !res.ok && res.reason === 'login' ? 'access.mode.needLogin' : 'access.mode.failed'),
                );
                return;
            }
            if (res.session) useAuthStore.getState().setSession(res.session);
            void loadAdminStatus();
        }
        historyGroup(() => {
            applyDesign(draft, start);
            if (design) return;
            useConfigStore.getState().updateFrontend({
                language: draft.language,
                guidelinesEnabled: true,
                guidelinesWidth: draft.width,
                guidelinesHeight: draft.height,
                // The resolution is known now — the readout and the lines have done their job
                // on the device; the editor keeps showing the lines.
                guidelinesShowInFrontend: false,
                guidelinesShowResolution: false,
                setupWizardDone: true,
            });
            const dash = useDashboardStore.getState();
            const layout = dash.layouts[0];
            const name = draft.layoutName.trim();
            if (layout && name && name !== layout.name) {
                dash.renameLayout(layout.id, name);
                dash.setLayoutSlug(layout.id, slugify(name));
            }
        }, title);
        if (!design) useAdminPrefsStore.getState().setAutoSave(draft.autoSave);
        save();
        closeWizard();
        if (!design) navigate('/admin/editor?assist=1');
    };

    return (
        <ConfigModal title={title} maxWidth={1560} maxHeight={960} onClose={closeWizard}>
            <div
                data-aura-setup-wizard
                data-aura-setup-mode={mode}
                data-aura-setup-path={draft.path}
                className="flex flex-col"
                style={{ height: '100%', minHeight: 0 }}
            >
                <StepBar steps={steps} stepIdx={stepIdx} t={t} onPick={(i) => i < stepIdx && setStepIdx(i)} />

                <div className="aura-scroll flex-1 overflow-y-auto px-6 py-4" style={{ minHeight: 0 }}>
                    {step === 'welcome' && <WelcomeStep draft={draft} t={t} setLanguage={setLanguage} patch={patch} />}
                    {step === 'device' && <DeviceStep draft={draft} t={t} patch={patch} setDevice={setDevice} />}
                    {step === 'raster' && <RasterStep draft={draft} t={t} patch={patch} existing={existing} />}
                    {step === 'width' && <WidthStep draft={draft} t={t} patch={patch} existing={existing} />}
                    {step === 'grid' && <GridStep draft={draft} t={t} patch={patch} full={draft.path === 'full'} />}
                    {step === 'look' && <LookStep draft={draft} t={t} patch={patch} full={draft.path === 'full'} />}
                    {step === 'header' && <HeaderStep draft={draft} t={t} patch={patch} existing={existing} />}
                    {step === 'menu' && <MenuStep draft={draft} t={t} patch={patch} existing={existing} />}
                    {step === 'tabbar' && <TabBarStep draft={draft} t={t} patch={patch} existing={existing} />}
                    {step === 'nav' && <NavStep draft={draft} t={t} patch={patch} existing={existing} />}
                    {step === 'numbers' && <NumbersStep draft={draft} t={t} patch={patch} existing={existing} />}
                    {step === 'layout' && (
                        <LayoutStep
                            draft={draft}
                            t={t}
                            setName={(layoutName) => {
                                setNameTouched(true);
                                patch({ layoutName });
                            }}
                            patch={patch}
                        />
                    )}
                    {step === 'login' && (
                        <LoginStep t={t} access={access} choice={accessChoice} setChoice={setAccessChoice} />
                    )}
                    {step === 'done' && (
                        <DoneStep
                            draft={draft}
                            t={t}
                            design={design}
                            access={
                                design || !access
                                    ? null
                                    : t(`access.mode.${accessChoice ?? access.mode}` as TranslationKey)
                            }
                        />
                    )}
                    {step === 'done' && applyError && (
                        <p className="text-sm mt-3" style={{ color: 'var(--accent-red)' }} data-aura-setup-apply-error>
                            {applyError}
                        </p>
                    )}
                </div>

                <div className="flex items-center gap-2 px-6 py-3" style={{ borderTop: '1px solid var(--app-border)' }}>
                    {!design && (
                        <button
                            data-aura-setup-skip
                            onClick={skip}
                            className="text-xs hover:underline"
                            style={{ color: 'var(--text-secondary)' }}
                            title={t('setup.skipHint')}
                        >
                            {t('setup.skip')}
                        </button>
                    )}
                    <div className="flex-1" />
                    {stepIdx > 0 && (
                        <button
                            data-aura-setup-back
                            onClick={() => setStepIdx(stepIdx - 1)}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm"
                            style={fieldStyle}
                        >
                            <ChevronLeft size={14} /> {t('setup.back')}
                        </button>
                    )}
                    {step === 'done' ? (
                        <button
                            data-aura-setup-apply
                            onClick={() => void apply()}
                            disabled={applying}
                            className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-sm font-medium text-white"
                            style={{ background: 'var(--accent)' }}
                        >
                            <Sparkles size={14} /> {design ? t('setup.applyDesign') : t('setup.apply')}
                        </button>
                    ) : (
                        <button
                            data-aura-setup-next
                            onClick={() => setStepIdx(stepIdx + 1)}
                            disabled={step === 'layout' && !draft.layoutName.trim()}
                            className="flex items-center gap-1 px-4 py-1.5 rounded-lg text-sm font-medium text-white disabled:opacity-40"
                            style={{ background: 'var(--accent)' }}
                        >
                            {step === 'welcome' ? t('setup.start') : t('setup.next')} <ChevronRight size={14} />
                        </button>
                    )}
                </div>
            </div>
        </ConfigModal>
    );
}

function StepBar({
    steps,
    stepIdx,
    t,
    onPick,
}: {
    steps: StepId[];
    stepIdx: number;
    t: T;
    onPick: (i: number) => void;
}) {
    // Every step keeps its name; a long row just packs tighter.
    const compact = steps.length > 7;
    return (
        <ol className="flex items-center gap-x-1 gap-y-1 px-6 pt-4 pb-3 flex-wrap" data-aura-setup-steps>
            {steps.map((id, i) => {
                const done = i < stepIdx;
                const current = i === stepIdx;
                const label = t(`setup.step.${id}` as TranslationKey);
                return (
                    <li key={id} className="flex items-center gap-1">
                        <button
                            type="button"
                            onClick={() => onPick(i)}
                            disabled={!done}
                            data-aura-setup-step={id}
                            aria-current={current ? 'step' : undefined}
                            title={label}
                            className={`flex items-center rounded-lg text-xs py-1 ${compact ? 'gap-1 px-1' : 'gap-1.5 px-1.5'}`}
                            style={{
                                color: current || done ? 'var(--text-primary)' : 'var(--text-secondary)',
                                fontWeight: current ? 600 : 400,
                                cursor: done ? 'pointer' : 'default',
                            }}
                        >
                            <span
                                className="inline-flex items-center justify-center rounded-full w-5 h-5 text-[10px] font-bold"
                                style={{
                                    background: current || done ? 'var(--accent)' : 'var(--app-bg)',
                                    color: current || done ? '#fff' : 'var(--text-secondary)',
                                    border: `1px solid ${current || done ? 'var(--accent)' : 'var(--app-border)'}`,
                                }}
                            >
                                {done ? <Check size={11} /> : i + 1}
                            </span>
                            {label}
                        </button>
                        {i < steps.length - 1 && (
                            <span
                                className={compact ? 'w-1.5 h-px' : 'w-4 h-px'}
                                style={{ background: 'var(--app-border)' }}
                            />
                        )}
                    </li>
                );
            })}
        </ol>
    );
}

function WelcomeStep({
    draft,
    t,
    setLanguage,
    patch,
}: {
    draft: Draft;
    t: T;
    setLanguage: (l: Lang) => void;
    patch: (p: Partial<Draft>) => void;
}) {
    return (
        <div className="max-w-4xl">
            <Heading title={t('setup.welcome.title')} text={t('setup.welcome.text')} />
            <Label>{t('setup.welcome.language')}</Label>
            <div className="flex gap-2">
                {(['de', 'en'] as const).map((l) => (
                    <button
                        key={l}
                        data-aura-setup-lang={l}
                        onClick={() => setLanguage(l)}
                        className="px-4 py-2 rounded-lg text-sm"
                        style={choiceStyle(draft.language === l)}
                    >
                        {l === 'de' ? 'Deutsch' : 'English'}
                    </button>
                ))}
            </div>
            <Label>{t('setup.welcome.path')}</Label>
            <div className="grid sm:grid-cols-2 gap-2">
                <ChoiceCard
                    active={draft.path === 'quick'}
                    onClick={() => patch({ path: 'quick' })}
                    picture={<Zap size={20} style={{ color: 'var(--accent)' }} />}
                    title={t('setup.welcome.quick')}
                    hint={t('setup.welcome.quickHint')}
                    data={{ 'data-aura-setup-path-choice': 'quick' }}
                />
                <ChoiceCard
                    active={draft.path === 'full'}
                    onClick={() => patch({ path: 'full' })}
                    picture={<SlidersHorizontal size={20} style={{ color: 'var(--accent)' }} />}
                    title={t('setup.welcome.full')}
                    hint={t('setup.welcome.fullHint')}
                    data={{ 'data-aura-setup-path-choice': 'full' }}
                />
            </div>
            <ul className="text-sm space-y-1.5 mt-4" style={{ color: 'var(--text-primary)' }}>
                {(draft.path === 'quick'
                    ? (['device', 'grid', 'look', 'layout', 'done'] as const)
                    : (['device', 'design', 'layout', 'done'] as const)
                ).map((id) => (
                    <li key={id} className="flex gap-2">
                        <Check size={14} className="mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} />
                        {t(`setup.welcome.item.${id}` as TranslationKey)}
                    </li>
                ))}
            </ul>
            <p className="text-xs mt-6" style={{ color: 'var(--text-secondary)' }}>
                {t('setup.welcome.later')}
            </p>
        </div>
    );
}

const DEVICE_ICONS: Record<DeviceKind, typeof Tablet> = {
    wall: Tablet,
    phone: Smartphone,
    pc: Monitor,
    mixed: MonitorSmartphone,
};

function DeviceStep({
    draft,
    t,
    patch,
    setDevice,
}: {
    draft: Draft;
    t: T;
    patch: (p: Partial<Draft>) => void;
    setDevice: (d: DeviceKind) => void;
}) {
    const frontendUrl = `${location.origin}${location.pathname}#/`;
    return (
        <div>
            <Heading title={t('setup.device.title')} text={t('setup.device.text')} />
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {(Object.keys(DEVICE_ICONS) as DeviceKind[]).map((d) => {
                    const Icon = DEVICE_ICONS[d];
                    return (
                        <button
                            key={d}
                            data-aura-setup-device={d}
                            onClick={() => setDevice(d)}
                            className="flex flex-col items-start gap-1.5 p-3 rounded-xl text-left"
                            style={choiceStyle(draft.device === d)}
                        >
                            <Icon size={22} style={{ color: 'var(--accent)' }} />
                            <span className="text-sm font-medium">{t(`setup.device.${d}` as TranslationKey)}</span>
                            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                                {t(`setup.device.${d}.hint` as TranslationKey)}
                            </span>
                        </button>
                    );
                })}
            </div>

            <Label>{t('setup.device.size')}</Label>
            <div className="flex items-center gap-2 flex-wrap">
                <button
                    data-aura-setup-measure
                    onClick={() => patch({ width: window.innerWidth, height: window.innerHeight })}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs"
                    style={fieldStyle}
                >
                    <Ruler size={13} />
                    {t('setup.device.measure', { w: window.innerWidth, h: window.innerHeight })}
                </button>
                {SIZE_PRESETS[draft.device].map((p) => (
                    <button
                        key={`${p.w}x${p.h}`}
                        onClick={() => patch({ width: p.w, height: p.h })}
                        className="px-3 py-1.5 rounded-lg text-xs"
                        style={choiceStyle(draft.width === p.w && draft.height === p.h)}
                    >
                        {p.w} × {p.h} <span style={{ color: 'var(--text-secondary)' }}>· {p.label}</span>
                    </button>
                ))}
            </div>
            <div className="flex items-center gap-2 mt-3 text-sm" style={{ color: 'var(--text-primary)' }}>
                <input
                    data-aura-setup-width
                    type="number"
                    min={200}
                    max={8000}
                    value={draft.width}
                    onChange={(e) => patch({ width: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-24 px-2 py-1 rounded-lg text-sm"
                    style={fieldStyle}
                />
                ×
                <input
                    data-aura-setup-height
                    type="number"
                    min={200}
                    max={8000}
                    value={draft.height}
                    onChange={(e) => patch({ height: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-24 px-2 py-1 rounded-lg text-sm"
                    style={fieldStyle}
                />
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    px
                </span>
            </div>
            <p className="text-xs mt-4 max-w-4xl" style={{ color: 'var(--text-secondary)' }}>
                {t('setup.device.onDevice')}{' '}
                <code className="px-1 rounded" style={{ background: 'var(--app-bg)' }}>
                    {frontendUrl}
                </code>
            </p>
        </div>
    );
}

function ThemeTile({ theme, active, onPick }: { theme: Theme; active: boolean; onPick: () => void }) {
    const v = theme.vars;
    return (
        <button
            data-aura-setup-theme={theme.id}
            onClick={onPick}
            className="rounded-lg p-1.5 text-left"
            style={{ border: `2px solid ${active ? 'var(--accent)' : 'transparent'}` }}
            title={theme.name}
        >
            <div
                className="rounded-md p-1.5 flex gap-1"
                style={{ background: v['--app-bg'], border: `1px solid ${v['--app-border']}` }}
            >
                <div
                    className="flex-1 h-7 rounded"
                    style={{ background: v['--widget-bg'], border: `1px solid ${v['--widget-border']}` }}
                >
                    <div className="h-1.5 w-6 rounded-full m-1.5" style={{ background: v['--accent'] }} />
                </div>
                <div
                    className="w-5 h-7 rounded"
                    style={{ background: v['--widget-bg'], border: `1px solid ${v['--widget-border']}` }}
                />
            </div>
            <div className="text-[11px] mt-1 truncate" style={{ color: 'var(--text-primary)' }}>
                {theme.name}
            </div>
        </button>
    );
}

function ThemeGrid({ themes, value, onPick }: { themes: Theme[]; value: string; onPick: (id: string) => void }) {
    return (
        <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-1">
            {themes.map((th) => (
                <ThemeTile key={th.id} theme={th} active={th.id === value} onPick={() => onPick(th.id)} />
            ))}
        </div>
    );
}

/** Two sample tiles in the picked theme and font size. */
function LookPreview({
    theme,
    fontScale,
    controlScale,
    t,
}: {
    theme: Theme;
    fontScale: number;
    controlScale: number;
    t: T;
}) {
    const v = theme.vars;
    const tile: React.CSSProperties = {
        background: v['--widget-bg'],
        border: `${v['--widget-border-width'] ?? '1px'} solid ${v['--widget-border']}`,
        borderRadius: v['--widget-radius'],
        boxShadow: v['--widget-shadow'],
        padding: 12 * fontScale,
    };
    return (
        <div
            data-aura-setup-preview
            className="rounded-xl p-3 space-y-2"
            style={{ background: v['--app-bg'], border: `1px solid ${v['--app-border']}` }}
        >
            <div style={tile}>
                <div style={{ color: v['--text-secondary'], fontSize: 12 * fontScale }}>
                    {t('setup.look.sampleRoom')}
                </div>
                <div style={{ color: v['--text-primary'], fontSize: 26 * fontScale, fontWeight: 600 }}>21,5 °C</div>
            </div>
            <div style={{ ...tile, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ color: v['--text-primary'], fontSize: 14 * fontScale }}>
                    {t('setup.look.sampleLight')}
                </span>
                <span
                    style={{
                        width: 34 * controlScale,
                        height: 20 * controlScale,
                        borderRadius: 999,
                        background: v['--accent'],
                        position: 'relative',
                    }}
                >
                    <span
                        style={{
                            position: 'absolute',
                            right: 2,
                            top: 2,
                            width: 16 * controlScale,
                            height: 16 * controlScale,
                            borderRadius: 999,
                            background: '#fff',
                        }}
                    />
                </span>
            </div>
        </div>
    );
}

function LookStep({
    draft,
    t,
    patch,
    full,
}: {
    draft: Draft;
    t: T;
    patch: (p: Partial<Draft>) => void;
    full: boolean;
}) {
    const auto = draft.brightness === 'browser';
    const previewId = auto ? draft.darkThemeId : draft.themeId;
    const sources: { v: BrightnessSource; key: TranslationKey }[] = [
        { v: 'fixed', key: 'setup.look.fixed' },
        { v: 'browser', key: 'setup.look.browser' },
        { v: 'datapoint', key: 'setup.look.button' },
    ];
    return (
        <div>
            <Heading title={t('setup.look.title')} text={t('setup.look.text')} />
            <div className="grid md:grid-cols-[1fr_300px] gap-6">
                <div>
                    <Label>{t('setup.look.brightness')}</Label>
                    <div className="flex gap-2 flex-wrap">
                        {sources.map((s) => (
                            <button
                                key={s.v}
                                data-aura-setup-brightness={s.v}
                                onClick={() => patch({ brightness: s.v })}
                                className="px-3 py-1.5 rounded-lg text-xs"
                                style={choiceStyle(draft.brightness === s.v)}
                            >
                                {t(s.key)}
                            </button>
                        ))}
                    </div>
                    {auto ? (
                        <>
                            <Label>{t('setup.look.lightTheme')}</Label>
                            <ThemeGrid
                                themes={THEMES.filter((th) => !th.dark)}
                                value={draft.lightThemeId}
                                onPick={(lightThemeId) => patch({ lightThemeId })}
                            />
                            <Label>{t('setup.look.darkTheme')}</Label>
                            <ThemeGrid
                                themes={THEMES.filter((th) => th.dark)}
                                value={draft.darkThemeId}
                                onPick={(darkThemeId) => patch({ darkThemeId })}
                            />
                        </>
                    ) : (
                        <>
                            <Label>{t('setup.look.theme')}</Label>
                            <ThemeGrid themes={THEMES} value={draft.themeId} onPick={(themeId) => patch({ themeId })} />
                        </>
                    )}
                </div>
                <div>
                    <Label>{t('setup.look.preview')}</Label>
                    {/* Light and dark side by side, drawn smaller, so the column stays short. */}
                    <div className={auto ? 'grid grid-cols-2 gap-2' : ''}>
                        {(auto ? [draft.lightThemeId, draft.darkThemeId] : [previewId]).map((id) => (
                            <LookPreview
                                key={id}
                                theme={getTheme(id)}
                                fontScale={draft.fontScale * (auto ? 0.6 : 1)}
                                controlScale={(draft.controlScale ?? draft.fontScale) * (auto ? 0.6 : 1)}
                                t={t}
                            />
                        ))}
                    </div>
                    <Label>{t('setup.look.font')}</Label>
                    <div className="flex gap-2">
                        {FONT_SCALES.map((f) => (
                            <button
                                key={f.v}
                                data-aura-setup-font={f.v}
                                onClick={() => patch({ fontScale: f.v })}
                                className="px-3 py-1.5 rounded-lg text-xs"
                                style={choiceStyle(draft.fontScale === f.v)}
                            >
                                {t(f.key)}
                            </button>
                        ))}
                    </div>
                    <p className="text-xs mt-2" style={{ color: 'var(--text-secondary)' }}>
                        {t('setup.look.fontHint')}
                    </p>
                    {full && (
                        <>
                            <Label>{t('setup.look.controls')}</Label>
                            <div className="flex gap-2 flex-wrap">
                                <Pill
                                    active={draft.controlScale === undefined}
                                    onClick={() => patch({ controlScale: undefined })}
                                    data={{ 'data-aura-setup-controls': 'follow' }}
                                >
                                    {t('setup.look.controlsFollow')}
                                </Pill>
                                {FONT_SCALES.map((f) => (
                                    <Pill
                                        key={f.v}
                                        active={draft.controlScale === f.v}
                                        onClick={() => patch({ controlScale: f.v })}
                                        data={{ 'data-aura-setup-controls': String(f.v) }}
                                    >
                                        {t(f.key)}
                                    </Pill>
                                ))}
                            </div>
                            <Hint>{t('setup.look.controlsHint')}</Hint>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}

function LayoutStep({
    draft,
    t,
    setName,
    patch,
}: {
    draft: Draft;
    t: T;
    setName: (n: string) => void;
    patch: (p: Partial<Draft>) => void;
}) {
    return (
        <div className="max-w-4xl">
            <Heading title={t('setup.layout.title')} text={t('setup.layout.text')} />
            <Label>{t('setup.layout.name')}</Label>
            <input
                data-aura-setup-layout-name
                value={draft.layoutName}
                onChange={(e) => setName(e.target.value)}
                className="w-full max-w-xl px-3 py-2 rounded-lg text-sm"
                style={fieldStyle}
            />
            <p className="text-xs mt-2" style={{ color: 'var(--text-secondary)' }}>
                {t('setup.layout.url', { slug: slugify(draft.layoutName || 'layout') })}
            </p>
            <label
                className="flex items-start gap-2 mt-6 text-sm cursor-pointer"
                style={{ color: 'var(--text-primary)' }}
            >
                <input
                    data-aura-setup-autosave
                    type="checkbox"
                    checked={draft.autoSave}
                    onChange={(e) => patch({ autoSave: e.target.checked })}
                    className="mt-0.5"
                />
                <span>
                    {t('setup.layout.autoSave')}
                    <span className="block text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                        {t('setup.layout.autoSaveHint')}
                    </span>
                </span>
            </label>
        </div>
    );
}

function DoneStep({ draft, t, design, access }: { draft: Draft; t: T; design: boolean; access: string | null }) {
    const themeName =
        draft.brightness === 'browser'
            ? `${getTheme(draft.lightThemeId).name} / ${getTheme(draft.darkThemeId).name}`
            : getTheme(draft.themeId).name;
    const font = FONT_SCALES.find((f) => f.v === draft.fontScale);
    const full = draft.path === 'full';
    const rows: [string, string][] = [];
    if (!design) {
        rows.push([t('setup.welcome.language'), draft.language === 'de' ? 'Deutsch' : 'English']);
        rows.push([
            t('setup.step.device'),
            `${t(`setup.device.${draft.device}` as TranslationKey)} · ${draft.width} × ${draft.height}`,
        ]);
    }
    if (full) {
        rows.push([
            t('setup.step.raster'),
            t('setup.done.raster', { row: draft.rowHeight, col: draft.snapX, gap: draft.gap, pad: draft.padding }),
        ]);
        rows.push([
            t('setup.step.width'),
            draft.widthMode === 'fixed'
                ? `${t('setup.width.fixed')}${draft.center ? ` · ${t('setup.width.center')}` : ''}`
                : `${t('setup.width.fluid')} · ${t(`setup.width.height.${draft.heightMode}` as TranslationKey)}`,
        ]);
    }
    rows.push([
        t('setup.step.grid'),
        `${
            draft.tabletBreakpoint > 0 ? `${t('setup.grid.columns')} (${draft.tabletCols})` : t('setup.grid.exact')
        } · ${t(draft.mobileCols === 1 ? 'setup.grid.phone1' : 'setup.grid.phone2')}`,
    ]);
    rows.push([t('setup.step.look'), `${themeName} · ${font ? t(font.key) : draft.fontScale}`]);
    if (full) {
        rows.push([
            t('setup.step.header'),
            draft.showHeader
                ? [
                      draft.headerTitle || 'Aura',
                      draft.headerClock && t('setup.header.clock'),
                      draft.showBell && t('setup.header.bell'),
                  ]
                      .filter(Boolean)
                      .join(' · ')
                : t('setup.header.hide'),
        ]);
        rows.push([t('setup.step.menu'), t(`setup.menu.${draft.menu}` as TranslationKey)]);
        rows.push([
            t('setup.step.tabbar'),
            `${t(`setup.tabbar.${draft.tabPosition}` as TranslationKey)} · ${t(
                `setup.tabbar.style.${draft.tabStyle}` as TranslationKey,
            )}`,
        ]);
        rows.push([
            t('setup.step.nav'),
            [
                t(`setup.nav.swipe.${draft.swipe}` as TranslationKey),
                draft.idleReturn && t('setup.done.idle', { s: draft.idleDelay }),
            ]
                .filter(Boolean)
                .join(' · '),
        ]);
        rows.push([t('setup.step.numbers'), `${formatNum(1234.5678, draft.decimals, draft.numberFormat)} W`]);
    }
    if (!design) rows.push([t('setup.step.layout'), draft.layoutName.trim()]);
    if (access) rows.push([t('setup.step.login'), access]);
    return (
        <div className="grid lg:grid-cols-[minmax(0,1fr)_320px] gap-x-8">
            <div>
                <Heading
                    title={t('setup.done.title')}
                    text={design ? t('setup.done.textDesign') : t('setup.done.text')}
                />
                <table className="text-sm w-full" data-aura-setup-summary>
                    <tbody>
                        {rows.map(([k, v]) => (
                            <tr key={k} style={{ borderBottom: '1px solid var(--app-border)' }}>
                                <td
                                    className="py-1.5 pr-4 whitespace-nowrap"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    {k}
                                </td>
                                <td className="py-1.5" style={{ color: 'var(--text-primary)' }}>
                                    {v}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <div>
                {!design && (
                    <>
                        <Label>{t('setup.done.later')}</Label>
                        <ul className="text-xs space-y-1" style={{ color: 'var(--text-primary)' }}>
                            {(['devices', 'mobile', 'backup'] as const).map((k) => (
                                <li key={k}>· {t(`setup.done.later.${k}` as TranslationKey)}</li>
                            ))}
                        </ul>
                    </>
                )}
                <a
                    href={docsUrl('start/')}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs mt-3 hover:underline"
                    style={{ color: 'var(--accent)' }}
                >
                    {t('dashboard.start.docs')} <ExternalLink size={12} />
                </a>
            </div>
        </div>
    );
}
