import { useMemo, useState } from 'react';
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
} from 'lucide-react';
import { ConfigModal } from '../config/ConfigModal';
import { useConfigStore } from '../../store/configStore';
import { useThemeStore, normalizeBrightnessSource, type BrightnessSource } from '../../store/themeStore';
import { useDashboardStore } from '../../store/dashboardStore';
import { useAdminPrefsStore } from '../../store/adminPrefsStore';
import { useSetupWizardStore } from '../../store/setupWizardStore';
import { historyGroup } from '../../store/editHistory';
import { THEMES, getTheme, type Theme } from '../../themes';
import { slugify } from '../../utils/slugify';
import { docsUrl } from '../../utils/docsUrl';
import { de, type TranslationKey } from '../../i18n/de';
import { en } from '../../i18n/en';

type Lang = 'de' | 'en';
type DeviceKind = 'wall' | 'phone' | 'pc' | 'mixed';
type StepId = 'welcome' | 'device' | 'grid' | 'look' | 'layout' | 'done';

const STEPS: StepId[] = ['welcome', 'device', 'grid', 'look', 'layout', 'done'];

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

interface Draft {
    language: Lang;
    device: DeviceKind;
    width: number;
    height: number;
    /** 0 = desktop grid on every width above the phone breakpoint. */
    tabletBreakpoint: number;
    tabletCols: number;
    mobileCols: number;
    themeId: string;
    brightness: BrightnessSource;
    lightThemeId: string;
    darkThemeId: string;
    fontScale: number;
    layoutName: string;
    autoSave: boolean;
}

/** The wizard speaks the language picked in step 1 before it is applied. */
function makeT(lang: Lang) {
    const dict = lang === 'en' ? en : de;
    return (key: TranslationKey, vars?: Record<string, string | number>) => {
        const str = dict[key] ?? de[key] ?? key;
        return vars ? str.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`)) : str;
    };
}
type T = ReturnType<typeof makeT>;

function defaultLayoutName(device: DeviceKind, t: T): string {
    return t(`setup.layout.default.${device}` as TranslationKey);
}

/** The grid behaviour a device kind usually wants (docs: start/#grid-und-breakpoints). */
function recommendedGrid(device: DeviceKind): Pick<Draft, 'tabletBreakpoint' | 'tabletCols' | 'mobileCols'> {
    return device === 'mixed'
        ? { tabletBreakpoint: 1280, tabletCols: 2, mobileCols: 1 }
        : { tabletBreakpoint: 0, tabletCols: 2, mobileCols: 1 };
}

function initialDraft(): Draft {
    const fe = useConfigStore.getState().frontend;
    const th = useThemeStore.getState();
    const lang: Lang = fe.language === 'en' ? 'en' : 'de';
    return {
        language: lang,
        device: 'wall',
        width: fe.guidelinesWidth || 1280,
        height: fe.guidelinesHeight || 800,
        ...recommendedGrid('wall'),
        themeId: th.themeId,
        brightness: normalizeBrightnessSource(th.brightnessSource, th.followBrowser),
        lightThemeId: th.browserLightThemeId,
        darkThemeId: th.browserDarkThemeId,
        fontScale: fe.fontScale || 1,
        layoutName: defaultLayoutName('wall', makeT(lang)),
        autoSave: true,
    };
}

const fieldStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};

function choiceStyle(active: boolean): React.CSSProperties {
    return {
        background: active ? 'color-mix(in srgb, var(--accent) 14%, var(--app-bg))' : 'var(--app-bg)',
        border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
        color: 'var(--text-primary)',
    };
}

/**
 * Start assistant (first setup): walks through the settings of the docs page
 * "Erste Schritte" and ends in the page assistant. Everything stays a draft until
 * "Übernehmen" — cancelling changes nothing.
 */
export function SetupWizard({ save }: { save: () => void }) {
    const open = useSetupWizardStore((s) => s.open);
    if (!open) return null;
    return <SetupWizardDialog save={save} />;
}

function SetupWizardDialog({ save }: { save: () => void }) {
    const navigate = useNavigate();
    const closeWizard = useSetupWizardStore((s) => s.closeWizard);
    const [draft, setDraft] = useState<Draft>(initialDraft);
    const [stepIdx, setStepIdx] = useState(0);
    const [nameTouched, setNameTouched] = useState(false);
    const t = useMemo(() => makeT(draft.language), [draft.language]);
    const step = STEPS[stepIdx];
    const patch = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));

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

    const apply = () => {
        historyGroup(() => {
            const fe = useConfigStore.getState();
            fe.updateFrontend({
                language: draft.language,
                guidelinesEnabled: true,
                guidelinesWidth: draft.width,
                guidelinesHeight: draft.height,
                // The resolution is known now — the readout and the lines have done their job
                // on the device; the editor keeps showing the lines.
                guidelinesShowInFrontend: false,
                guidelinesShowResolution: false,
                tabletBreakpoint: draft.tabletBreakpoint,
                tabletCols: draft.tabletCols,
                mobileCols: draft.mobileCols,
                fontScale: draft.fontScale,
                setupWizardDone: true,
            });
            const th = useThemeStore.getState();
            if (draft.brightness === 'browser') {
                th.applyThemePreset(draft.darkThemeId);
                th.setBrowserLightThemeId(draft.lightThemeId);
                th.setBrowserDarkThemeId(draft.darkThemeId);
            } else {
                th.applyThemePreset(draft.themeId);
            }
            th.setBrightnessSource(draft.brightness);
            const dash = useDashboardStore.getState();
            const layout = dash.layouts[0];
            const name = draft.layoutName.trim();
            if (layout && name && name !== layout.name) {
                dash.renameLayout(layout.id, name);
                dash.setLayoutSlug(layout.id, slugify(name));
            }
        }, t('setup.title'));
        useAdminPrefsStore.getState().setAutoSave(draft.autoSave);
        save();
        closeWizard();
        navigate('/admin/editor?assist=1');
    };

    return (
        <ConfigModal title={t('setup.title')} maxWidth={980} maxHeight={720} onClose={closeWizard}>
            <div data-aura-setup-wizard className="flex flex-col" style={{ height: '100%', minHeight: 0 }}>
                <StepBar stepIdx={stepIdx} t={t} onPick={(i) => i < stepIdx && setStepIdx(i)} />

                <div className="aura-scroll flex-1 overflow-y-auto px-6 py-5" style={{ minHeight: 0 }}>
                    {step === 'welcome' && <WelcomeStep draft={draft} t={t} setLanguage={setLanguage} />}
                    {step === 'device' && <DeviceStep draft={draft} t={t} patch={patch} setDevice={setDevice} />}
                    {step === 'grid' && <GridStep draft={draft} t={t} patch={patch} />}
                    {step === 'look' && <LookStep draft={draft} t={t} patch={patch} />}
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
                    {step === 'done' && <DoneStep draft={draft} t={t} />}
                </div>

                <div className="flex items-center gap-2 px-6 py-3" style={{ borderTop: '1px solid var(--app-border)' }}>
                    <button
                        data-aura-setup-skip
                        onClick={skip}
                        className="text-xs hover:underline"
                        style={{ color: 'var(--text-secondary)' }}
                        title={t('setup.skipHint')}
                    >
                        {t('setup.skip')}
                    </button>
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
                            onClick={apply}
                            className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-sm font-medium text-white"
                            style={{ background: 'var(--accent)' }}
                        >
                            <Sparkles size={14} /> {t('setup.apply')}
                        </button>
                    ) : (
                        <button
                            data-aura-setup-next
                            onClick={() => setStepIdx(stepIdx + 1)}
                            disabled={step === 'layout' && !draft.layoutName.trim()}
                            className="flex items-center gap-1 px-4 py-1.5 rounded-lg text-sm font-medium text-white disabled:opacity-40"
                            style={{ background: 'var(--accent)' }}
                        >
                            {stepIdx === 0 ? t('setup.start') : t('setup.next')} <ChevronRight size={14} />
                        </button>
                    )}
                </div>
            </div>
        </ConfigModal>
    );
}

function StepBar({ stepIdx, t, onPick }: { stepIdx: number; t: T; onPick: (i: number) => void }) {
    return (
        <ol className="flex items-center gap-1 px-6 pt-4 pb-3 flex-wrap" data-aura-setup-steps>
            {STEPS.map((id, i) => {
                const done = i < stepIdx;
                const current = i === stepIdx;
                return (
                    <li key={id} className="flex items-center gap-1">
                        <button
                            type="button"
                            onClick={() => onPick(i)}
                            disabled={!done}
                            data-aura-setup-step={id}
                            aria-current={current ? 'step' : undefined}
                            className="flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs"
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
                            {t(`setup.step.${id}` as TranslationKey)}
                        </button>
                        {i < STEPS.length - 1 && (
                            <span className="w-4 h-px" style={{ background: 'var(--app-border)' }} />
                        )}
                    </li>
                );
            })}
        </ol>
    );
}

function Heading({ title, text }: { title: string; text: string }) {
    return (
        <div className="mb-4">
            <h3 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                {title}
            </h3>
            <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
                {text}
            </p>
        </div>
    );
}

function Label({ children }: { children: React.ReactNode }) {
    return (
        <div className="text-xs font-medium mt-5 mb-2" style={{ color: 'var(--text-secondary)' }}>
            {children}
        </div>
    );
}

function WelcomeStep({ draft, t, setLanguage }: { draft: Draft; t: T; setLanguage: (l: Lang) => void }) {
    return (
        <div className="max-w-xl">
            <Heading title={t('setup.welcome.title')} text={t('setup.welcome.text')} />
            <ul className="text-sm space-y-1.5 mb-2" style={{ color: 'var(--text-primary)' }}>
                {(['device', 'grid', 'look', 'layout', 'done'] as const).map((id) => (
                    <li key={id} className="flex gap-2">
                        <Check size={14} className="mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} />
                        {t(`setup.welcome.item.${id}` as TranslationKey)}
                    </li>
                ))}
            </ul>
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
            <p className="text-xs mt-4 max-w-2xl" style={{ color: 'var(--text-secondary)' }}>
                {t('setup.device.onDevice')}{' '}
                <code className="px-1 rounded" style={{ background: 'var(--app-bg)' }}>
                    {frontendUrl}
                </code>
            </p>
        </div>
    );
}

function GridStep({ draft, t, patch }: { draft: Draft; t: T; patch: (p: Partial<Draft>) => void }) {
    const columns = draft.tabletBreakpoint > 0;
    return (
        <div className="max-w-2xl">
            <Heading title={t('setup.grid.title')} text={t('setup.grid.text')} />
            <div className="grid md:grid-cols-2 gap-2">
                <button
                    data-aura-setup-grid="exact"
                    onClick={() => patch({ tabletBreakpoint: 0 })}
                    className="p-3 rounded-xl text-left"
                    style={choiceStyle(!columns)}
                >
                    <div className="text-sm font-medium">{t('setup.grid.exact')}</div>
                    <div className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                        {t('setup.grid.exactHint')}
                    </div>
                </button>
                <button
                    data-aura-setup-grid="columns"
                    onClick={() => patch({ tabletBreakpoint: 1280 })}
                    className="p-3 rounded-xl text-left"
                    style={choiceStyle(columns)}
                >
                    <div className="text-sm font-medium">{t('setup.grid.columns')}</div>
                    <div className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                        {t('setup.grid.columnsHint')}
                    </div>
                </button>
            </div>
            {columns && (
                <>
                    <Label>{t('setup.grid.tabletCols')}</Label>
                    <div className="flex gap-2">
                        {[2, 3].map((n) => (
                            <button
                                key={n}
                                onClick={() => patch({ tabletCols: n })}
                                className="px-3 py-1.5 rounded-lg text-xs"
                                style={choiceStyle(draft.tabletCols === n)}
                            >
                                {t(n === 2 ? 'setup.grid.cols2' : 'setup.grid.cols3')}
                            </button>
                        ))}
                    </div>
                </>
            )}
            <Label>{t('setup.grid.phone')}</Label>
            <div className="flex gap-2">
                {[1, 2].map((n) => (
                    <button
                        key={n}
                        data-aura-setup-mobile-cols={n}
                        onClick={() => patch({ mobileCols: n })}
                        className="px-3 py-1.5 rounded-lg text-xs"
                        style={choiceStyle(draft.mobileCols === n)}
                    >
                        {t(n === 1 ? 'setup.grid.phone1' : 'setup.grid.phone2')}
                    </button>
                ))}
            </div>
            <p className="text-xs mt-5" style={{ color: 'var(--text-secondary)' }}>
                {t('setup.grid.recommended', { device: t(`setup.device.${draft.device}` as TranslationKey) })}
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
        <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-1">
            {themes.map((th) => (
                <ThemeTile key={th.id} theme={th} active={th.id === value} onPick={() => onPick(th.id)} />
            ))}
        </div>
    );
}

/** Two sample tiles in the picked theme and font size. */
function LookPreview({ theme, fontScale, t }: { theme: Theme; fontScale: number; t: T }) {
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
                        width: 34 * fontScale,
                        height: 20 * fontScale,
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
                            width: 16 * fontScale,
                            height: 16 * fontScale,
                            borderRadius: 999,
                            background: '#fff',
                        }}
                    />
                </span>
            </div>
        </div>
    );
}

function LookStep({ draft, t, patch }: { draft: Draft; t: T; patch: (p: Partial<Draft>) => void }) {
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
            <div className="grid md:grid-cols-[1fr_260px] gap-6">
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
                </div>
                <div>
                    <Label>{t('setup.look.preview')}</Label>
                    <LookPreview theme={getTheme(previewId)} fontScale={draft.fontScale} t={t} />
                    {auto && (
                        <div className="mt-2">
                            <LookPreview theme={getTheme(draft.lightThemeId)} fontScale={draft.fontScale} t={t} />
                        </div>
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
        <div className="max-w-xl">
            <Heading title={t('setup.layout.title')} text={t('setup.layout.text')} />
            <Label>{t('setup.layout.name')}</Label>
            <input
                data-aura-setup-layout-name
                value={draft.layoutName}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-sm"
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

function DoneStep({ draft, t }: { draft: Draft; t: T }) {
    const themeName =
        draft.brightness === 'browser'
            ? `${getTheme(draft.lightThemeId).name} / ${getTheme(draft.darkThemeId).name}`
            : getTheme(draft.themeId).name;
    const font = FONT_SCALES.find((f) => f.v === draft.fontScale);
    const rows: [string, string][] = [
        [t('setup.welcome.language'), draft.language === 'de' ? 'Deutsch' : 'English'],
        [
            t('setup.step.device'),
            `${t(`setup.device.${draft.device}` as TranslationKey)} · ${draft.width} × ${draft.height}`,
        ],
        [
            t('setup.step.grid'),
            `${
                draft.tabletBreakpoint > 0 ? `${t('setup.grid.columns')} (${draft.tabletCols})` : t('setup.grid.exact')
            } · ${t(draft.mobileCols === 1 ? 'setup.grid.phone1' : 'setup.grid.phone2')}`,
        ],
        [t('setup.step.look'), `${themeName} · ${font ? t(font.key) : draft.fontScale}`],
        [t('setup.step.layout'), draft.layoutName.trim()],
    ];
    return (
        <div className="max-w-2xl">
            <Heading title={t('setup.done.title')} text={t('setup.done.text')} />
            <table className="text-sm w-full" data-aura-setup-summary>
                <tbody>
                    {rows.map(([k, v]) => (
                        <tr key={k} style={{ borderBottom: '1px solid var(--app-border)' }}>
                            <td className="py-1.5 pr-4 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                                {k}
                            </td>
                            <td className="py-1.5" style={{ color: 'var(--text-primary)' }}>
                                {v}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
            <Label>{t('setup.done.later')}</Label>
            <ul className="text-xs space-y-1" style={{ color: 'var(--text-primary)' }}>
                {(['devices', 'mobile', 'backup'] as const).map((k) => (
                    <li key={k}>· {t(`setup.done.later.${k}` as TranslationKey)}</li>
                ))}
            </ul>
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
    );
}
