import { NUMBER_FORMATS, NUMBER_FORMAT_SAMPLES, formatNum } from '../../utils/formatValue';
import type { TranslationKey } from '../../i18n/de';
import { getTheme } from '../../themes';
import {
    DevicesDiagram,
    MenuPictogram,
    MiniDashboard,
    RasterDiagram,
    WidthDiagram,
    previewWidth,
} from './DesignPreview';
import {
    previewThemeId,
    type Draft,
    type MenuPlacement,
    type Patch,
    type T,
    type TabAlign,
    type TabStyle,
} from './setupDraft';
import { Check, ChoiceCard, Heading, Hint, Label, NumberPicker, Pill, WithPreview, fieldStyle } from './setupUi';

interface StepProps {
    draft: Draft;
    t: T;
    patch: Patch;
    /** The design assistant on an installation that already has widgets. */
    existing: boolean;
}

function PictureCaption({ children }: { children: string }) {
    return (
        <div className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
            {children}
        </div>
    );
}

/** "You can do more with this later" — set apart from the plain hints. */
function LaterNote({ children }: { children: string }) {
    return (
        <p
            data-aura-setup-later
            className="text-xs mt-4 p-2.5 rounded-lg leading-snug"
            style={{
                background: 'color-mix(in srgb, var(--accent) 8%, var(--app-bg))',
                border: '1px solid color-mix(in srgb, var(--accent) 30%, var(--app-border))',
                color: 'var(--text-primary)',
            }}
        >
            {children}
        </p>
    );
}

// ── Raster ───────────────────────────────────────────────────────────────────

export function RasterStep({ draft: d, t, patch, existing }: StepProps) {
    return (
        <WithPreview
            preview={
                <>
                    <PictureCaption>{t('setup.raster.pictureCaption')}</PictureCaption>
                    <RasterDiagram draft={d} t={t} />
                    <PictureCaption>{t('setup.preview.caption')}</PictureCaption>
                    <MiniDashboard draft={d} t={t} highlight="raster" />
                </>
            }
        >
            <Heading title={t('setup.raster.title')} text={t('setup.raster.text')} />
            <div className="grid lg:grid-cols-2 gap-x-6">
                <NumberPicker
                    label={t('setup.raster.rowHeight')}
                    hint={t('setup.raster.rowHeightHint')}
                    value={d.rowHeight}
                    presets={[10, 20, 30, 40]}
                    min={5}
                    max={200}
                    data="rowHeight"
                    onChange={(rowHeight) => patch({ rowHeight })}
                />
                <NumberPicker
                    label={t('setup.raster.snapX')}
                    hint={t('setup.raster.snapXHint')}
                    value={d.snapX}
                    presets={[10, 20, 30, 40]}
                    min={5}
                    max={200}
                    data="snapX"
                    onChange={(snapX) => patch({ snapX })}
                />
                <NumberPicker
                    label={t('setup.raster.gap')}
                    hint={t('setup.raster.gapHint')}
                    value={d.gap}
                    presets={[0, 5, 10, 16]}
                    min={0}
                    max={60}
                    data="gap"
                    onChange={(gap) => patch({ gap })}
                />
                <NumberPicker
                    label={t('setup.raster.padding')}
                    hint={t('setup.raster.paddingHint')}
                    value={d.padding}
                    presets={[8, 12, 16, 24]}
                    min={0}
                    max={60}
                    data="padding"
                    onChange={(padding) => patch({ padding })}
                />
            </div>
            {existing && (
                <p className="text-xs mt-5 p-2 rounded-lg" style={{ ...fieldStyle, color: 'var(--text-secondary)' }}>
                    {t('setup.raster.existingHint')}
                </p>
            )}
        </WithPreview>
    );
}

// ── Width ────────────────────────────────────────────────────────────────────

export function WidthStep({ draft: d, t, patch }: StepProps) {
    const heightModes = ['fixed', 'scale', 'fill'] as const;
    return (
        <WithPreview
            preview={
                <>
                    <PictureCaption>{t('setup.width.pictureCaption')}</PictureCaption>
                    <WidthDiagram draft={d} t={t} />
                    <PictureCaption>{t('setup.preview.caption')}</PictureCaption>
                    <MiniDashboard draft={d} t={t} highlight="width" />
                </>
            }
        >
            <Heading title={t('setup.width.title')} text={t('setup.width.text')} />
            <div className="grid sm:grid-cols-2 gap-2">
                <ChoiceCard
                    active={d.widthMode === 'fixed'}
                    onClick={() => patch({ widthMode: 'fixed' })}
                    title={t('setup.width.fixed')}
                    hint={t('setup.width.fixedHint')}
                    data={{ 'data-aura-setup-width-mode': 'fixed' }}
                />
                <ChoiceCard
                    active={d.widthMode === 'fluid'}
                    onClick={() => patch({ widthMode: 'fluid' })}
                    title={t('setup.width.fluid')}
                    hint={t('setup.width.fluidHint')}
                    data={{ 'data-aura-setup-width-mode': 'fluid' }}
                />
            </div>
            {d.widthMode === 'fixed' ? (
                <Check
                    checked={d.center}
                    onChange={(center) => patch({ center })}
                    label={t('setup.width.center')}
                    hint={t('setup.width.centerHint')}
                    data="center"
                />
            ) : (
                <>
                    <Label>{t('setup.width.height')}</Label>
                    <div className="flex gap-2 flex-wrap">
                        {heightModes.map((m) => (
                            <Pill
                                key={m}
                                active={d.heightMode === m}
                                onClick={() => patch({ heightMode: m })}
                                data={{ 'data-aura-setup-height-mode': m }}
                            >
                                {t(`setup.width.height.${m}` as TranslationKey)}
                            </Pill>
                        ))}
                    </div>
                    <Hint>{t(`setup.width.height.${d.heightMode}.hint` as TranslationKey)}</Hint>
                </>
            )}
        </WithPreview>
    );
}

// ── Tablet & phone ───────────────────────────────────────────────────────────

export function GridStep({ draft: d, t, patch, full }: Omit<StepProps, 'existing'> & { full: boolean }) {
    const columns = d.tabletBreakpoint > 0;
    return (
        <WithPreview
            preview={
                <>
                    <PictureCaption>{t('setup.grid.pictureCaption')}</PictureCaption>
                    <DevicesDiagram draft={d} t={t} />
                    {full && (
                        <>
                            <PictureCaption>{t('setup.grid.phonePreview')}</PictureCaption>
                            <div className="flex gap-3 items-start">
                                <MiniDashboard
                                    draft={d}
                                    t={t}
                                    highlight="grid"
                                    width={Math.round(previewWidth() * 0.3)}
                                    screen={{ w: 390, h: 844 }}
                                />
                                <MiniDashboard
                                    draft={d}
                                    t={t}
                                    highlight="grid"
                                    width={Math.round(previewWidth() * 0.5)}
                                    screen={{ w: 820, h: 1180 }}
                                />
                            </div>
                        </>
                    )}
                </>
            }
        >
            <Heading title={t('setup.grid.title')} text={t('setup.grid.text')} />
            <div className="grid sm:grid-cols-2 gap-2">
                <ChoiceCard
                    active={!columns}
                    onClick={() => patch({ tabletBreakpoint: 0 })}
                    title={t('setup.grid.exact')}
                    hint={t('setup.grid.exactHint')}
                    data={{ 'data-aura-setup-grid': 'exact' }}
                />
                <ChoiceCard
                    active={columns}
                    onClick={() => patch({ tabletBreakpoint: d.tabletBreakpoint || 1280 })}
                    title={t('setup.grid.columns')}
                    hint={t('setup.grid.columnsHint')}
                    data={{ 'data-aura-setup-grid': 'columns' }}
                />
            </div>
            {/* Pairs side by side so the detailed step fits without scrolling. */}
            {columns && (
                <div className="grid lg:grid-cols-2 gap-x-6">
                    <div>
                        <Label>{t('setup.grid.tabletCols')}</Label>
                        <div className="flex gap-2">
                            {[2, 3].map((n) => (
                                <Pill key={n} active={d.tabletCols === n} onClick={() => patch({ tabletCols: n })}>
                                    {t(n === 2 ? 'setup.grid.cols2' : 'setup.grid.cols3')}
                                </Pill>
                            ))}
                        </div>
                    </div>
                    {full && (
                        <NumberPicker
                            label={t('setup.grid.tabletBreak')}
                            hint={t('setup.grid.tabletBreakHint')}
                            value={d.tabletBreakpoint}
                            presets={[1024, 1280, 1440]}
                            min={d.mobileBreakpoint + 1}
                            max={4000}
                            data="tabletBreakpoint"
                            onChange={(tabletBreakpoint) => patch({ tabletBreakpoint })}
                        />
                    )}
                </div>
            )}
            <div className="grid lg:grid-cols-2 gap-x-6">
                <div>
                    <Label>{t('setup.grid.phone', { n: d.mobileBreakpoint })}</Label>
                    <div className="flex gap-2">
                        {[1, 2].map((n) => (
                            <Pill
                                key={n}
                                active={d.mobileCols === n}
                                onClick={() => patch({ mobileCols: n })}
                                data={{ 'data-aura-setup-mobile-cols': String(n) }}
                            >
                                {t(n === 1 ? 'setup.grid.phone1' : 'setup.grid.phone2')}
                            </Pill>
                        ))}
                    </div>
                </div>
                {full && (
                    <NumberPicker
                        label={t('setup.grid.mobileBreak')}
                        hint={t('setup.grid.mobileBreakHint')}
                        value={d.mobileBreakpoint}
                        presets={[480, 600, 768]}
                        min={0}
                        max={2000}
                        data="mobileBreakpoint"
                        onChange={(mobileBreakpoint) => patch({ mobileBreakpoint })}
                    />
                )}
            </div>
            {full && (
                <div className="grid lg:grid-cols-2 gap-x-6">
                    <div>
                        <Label>{t('setup.grid.landscape')}</Label>
                        <div className="flex gap-2">
                            {[0, 2, 3].map((n) => (
                                <Pill
                                    key={n}
                                    active={d.landscapeCols === n}
                                    onClick={() => patch({ landscapeCols: n })}
                                >
                                    {n === 0 ? t('setup.grid.landscapeOff') : t('setup.grid.diagCols', { n })}
                                </Pill>
                            ))}
                        </div>
                        <Hint>{t('setup.grid.landscapeHint')}</Hint>
                    </div>
                    <div>
                        <Label>{t('setup.grid.flowFill')}</Label>
                        <div className="flex gap-2 flex-wrap">
                            {(['count', 'height', 'compact'] as const).map((m) => (
                                <Pill key={m} active={d.flowFill === m} onClick={() => patch({ flowFill: m })}>
                                    {t(`setup.grid.flowFill.${m}` as TranslationKey)}
                                </Pill>
                            ))}
                        </div>
                        <Hint>{t(`setup.grid.flowFill.${d.flowFill}.hint` as TranslationKey)}</Hint>
                    </div>
                </div>
            )}
            <p className="text-xs mt-5" style={{ color: 'var(--text-secondary)' }}>
                {t('setup.grid.recommended', { device: t(`setup.device.${d.device}` as TranslationKey) })}
            </p>
        </WithPreview>
    );
}

// ── Header ───────────────────────────────────────────────────────────────────

export function HeaderStep({ draft: d, t, patch }: StepProps) {
    return (
        <WithPreview preview={<MiniDashboard draft={d} t={t} highlight="header" />}>
            <Heading title={t('setup.header.title')} text={t('setup.header.text')} />
            <div className="grid sm:grid-cols-2 gap-2">
                <ChoiceCard
                    active={d.showHeader}
                    onClick={() => patch({ showHeader: true })}
                    title={t('setup.header.show')}
                    hint={t('setup.header.showHint')}
                    data={{ 'data-aura-setup-header': 'on' }}
                />
                <ChoiceCard
                    active={!d.showHeader}
                    onClick={() => patch({ showHeader: false })}
                    title={t('setup.header.hide')}
                    hint={t('setup.header.hideHint')}
                    data={{ 'data-aura-setup-header': 'off' }}
                />
            </div>
            {d.showHeader && (
                <>
                    <Label>{t('setup.header.name')}</Label>
                    <input
                        data-aura-setup-header-title
                        value={d.headerTitle}
                        onChange={(e) => patch({ headerTitle: e.target.value })}
                        className="w-full max-w-sm px-3 py-2 rounded-lg text-sm"
                        style={fieldStyle}
                    />
                    <Check
                        checked={d.headerClock}
                        onChange={(headerClock) => patch({ headerClock })}
                        label={t('setup.header.clock')}
                        hint={t('setup.header.clockHint')}
                        data="clock"
                    />
                    <Check
                        checked={d.showBell}
                        onChange={(showBell) => patch({ showBell })}
                        label={t('setup.header.bell')}
                        hint={t('setup.header.bellHint')}
                        data="bell"
                    />
                    <Check
                        checked={d.showConnection}
                        onChange={(showConnection) => patch({ showConnection })}
                        label={t('setup.header.connection')}
                        hint={t('setup.header.connectionHint')}
                        data="connection"
                    />
                </>
            )}
        </WithPreview>
    );
}

// ── Section menu ─────────────────────────────────────────────────────────────

const MENU_CHOICES: MenuPlacement[] = ['top', 'left', 'right', 'bottom', 'button', 'off'];

export function MenuStep({ draft: d, t, patch }: StepProps) {
    return (
        <WithPreview preview={<MiniDashboard draft={d} t={t} highlight="menu" />}>
            <Heading title={t('setup.menu.title')} text={t('setup.menu.text')} />
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {MENU_CHOICES.map((m) => (
                    <ChoiceCard
                        key={m}
                        active={d.menu === m}
                        onClick={() => patch({ menu: m })}
                        title={t(`setup.menu.${m}` as TranslationKey)}
                        hint={t(`setup.menu.${m}.hint` as TranslationKey)}
                        picture={m === 'off' ? undefined : <MenuPictogram placement={m} />}
                        data={{ 'data-aura-setup-menu': m }}
                    />
                ))}
            </div>
            <Hint>{t('setup.menu.when')}</Hint>
            <LaterNote>{t('setup.menu.later')}</LaterNote>
        </WithPreview>
    );
}

// ── Tab bar ──────────────────────────────────────────────────────────────────

function TabStylePicture({ style }: { style: TabStyle }) {
    const v = { accent: 'var(--accent)', text: 'var(--text-secondary)' };
    const pill = style === 'filled' || style === 'pills';
    return (
        <div className="flex gap-1 items-center text-[10px] h-5">
            {['A', 'B', 'C'].map((l, i) => (
                <span
                    key={l}
                    className="px-1.5"
                    style={{
                        color: i === 0 ? (pill ? '#fff' : v.accent) : v.text,
                        fontWeight: i === 0 ? 700 : 400,
                        background: i === 0 && pill ? v.accent : 'transparent',
                        borderRadius: style === 'pills' ? 999 : 3,
                        borderBottom:
                            i === 0 && style === 'underline' ? `2px solid ${v.accent}` : '2px solid transparent',
                    }}
                >
                    {l}
                </span>
            ))}
        </div>
    );
}

function TabPositionPicture({ bottom }: { bottom: boolean }) {
    return (
        <svg viewBox="0 0 64 42" width={64} height={42} aria-hidden>
            <rect x={0.5} y={0.5} width={63} height={41} rx={4} fill="var(--app-bg)" stroke="var(--app-border)" />
            <rect x={1} y={bottom ? 35 : 1} width={62} height={6} fill="var(--accent)" opacity={0.75} />
            {[0, 1, 2].map((i) => (
                <rect
                    key={i}
                    x={4 + i * 19}
                    y={bottom ? 5 : 11}
                    width={17}
                    height={14}
                    rx={2}
                    fill="color-mix(in srgb, var(--text-secondary) 35%, transparent)"
                />
            ))}
        </svg>
    );
}

export function TabBarStep({ draft: d, t, patch }: StepProps) {
    const styles: TabStyle[] = ['underline', 'filled', 'pills', 'text'];
    const aligns: TabAlign[] = ['left', 'center', 'right', 'stretch'];
    return (
        <WithPreview preview={<MiniDashboard draft={d} t={t} highlight="tabbar" />}>
            <Heading title={t('setup.tabbar.title')} text={t('setup.tabbar.text')} />
            <div className="grid grid-cols-2 gap-2 max-w-md">
                {(['top', 'bottom'] as const).map((p) => (
                    <ChoiceCard
                        key={p}
                        active={d.tabPosition === p}
                        onClick={() => patch({ tabPosition: p })}
                        title={t(`setup.tabbar.${p}` as TranslationKey)}
                        hint={t(`setup.tabbar.${p}.hint` as TranslationKey)}
                        picture={<TabPositionPicture bottom={p === 'bottom'} />}
                        data={{ 'data-aura-setup-tab-position': p }}
                    />
                ))}
            </div>
            <Label>{t('setup.tabbar.style')}</Label>
            <div className="flex gap-2 flex-wrap">
                {styles.map((s) => (
                    <button
                        key={s}
                        type="button"
                        onClick={() => patch({ tabStyle: s })}
                        data-aura-setup-tab-style={s}
                        className="flex flex-col items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs"
                        style={{
                            background:
                                d.tabStyle === s
                                    ? 'color-mix(in srgb, var(--accent) 14%, var(--app-bg))'
                                    : 'var(--app-bg)',
                            border: `1px solid ${d.tabStyle === s ? 'var(--accent)' : 'var(--app-border)'}`,
                            color: 'var(--text-primary)',
                        }}
                    >
                        <TabStylePicture style={s} />
                        {t(`setup.tabbar.style.${s}` as TranslationKey)}
                    </button>
                ))}
            </div>
            <div className="grid lg:grid-cols-2 gap-x-6">
                <div>
                    <Label>{t('setup.tabbar.align')}</Label>
                    <div className="flex gap-2 flex-wrap">
                        {aligns.map((a) => (
                            <Pill key={a} active={d.tabAlign === a} onClick={() => patch({ tabAlign: a })}>
                                {t(`setup.tabbar.align.${a}` as TranslationKey)}
                            </Pill>
                        ))}
                    </div>
                </div>
                <NumberPicker
                    label={t('setup.tabbar.height')}
                    hint={t('setup.tabbar.heightHint')}
                    value={d.tabHeight}
                    presets={[36, 40, 48, 56]}
                    min={24}
                    max={120}
                    data="tabHeight"
                    onChange={(tabHeight) => patch({ tabHeight })}
                />
            </div>
            <Hint>{t('setup.tabbar.when')}</Hint>
            <LaterNote>{t('setup.tabbar.later')}</LaterNote>
        </WithPreview>
    );
}

// ── Navigation ───────────────────────────────────────────────────────────────

export function NavStep({ draft: d, t, patch }: StepProps) {
    return (
        <WithPreview preview={<MiniDashboard draft={d} t={t} highlight="nav" />}>
            <Heading title={t('setup.nav.title')} text={t('setup.nav.text')} />
            <Label>{t('setup.nav.swipe')}</Label>
            <div className="flex gap-2 flex-wrap">
                {(['off', 'tabs', 'sections'] as const).map((s) => (
                    <Pill
                        key={s}
                        active={d.swipe === s}
                        onClick={() => patch({ swipe: s })}
                        data={{ 'data-aura-setup-swipe': s }}
                    >
                        {t(`setup.nav.swipe.${s}` as TranslationKey)}
                    </Pill>
                ))}
            </div>
            <Hint>{t('setup.nav.swipeHint')}</Hint>
            <Check
                checked={d.idleReturn}
                onChange={(idleReturn) => patch({ idleReturn })}
                label={t('setup.nav.idle')}
                hint={t('setup.nav.idleHint')}
                data="idle"
            />
            {d.idleReturn && (
                <div className="flex gap-2 flex-wrap mt-2 ml-6">
                    {[30, 60, 120, 300].map((s) => (
                        <Pill key={s} active={d.idleDelay === s} onClick={() => patch({ idleDelay: s })}>
                            {s < 60 ? `${s} s` : `${s / 60} min`}
                        </Pill>
                    ))}
                </div>
            )}
        </WithPreview>
    );
}

// ── Numbers ──────────────────────────────────────────────────────────────────

export function NumbersStep({ draft: d, t, patch }: StepProps) {
    const v = getTheme(previewThemeId(d)).vars;
    return (
        <WithPreview preview={<MiniDashboard draft={d} t={t} highlight="numbers" />}>
            <Heading title={t('setup.numbers.title')} text={t('setup.numbers.text')} />
            <div
                data-aura-setup-number-sample
                className="inline-block rounded-xl px-5 py-3 mb-2"
                style={{ background: v['--widget-bg'], border: `1px solid ${v['--widget-border']}` }}
            >
                <div className="text-xs" style={{ color: v['--text-secondary'] }}>
                    {t('setup.sample.power')}
                </div>
                <div className="text-2xl font-semibold" style={{ color: v['--text-primary'] }}>
                    {formatNum(1234.5678, d.decimals, d.numberFormat)} W
                </div>
            </div>
            <Label>{t('setup.numbers.decimals')}</Label>
            <div className="flex gap-2">
                {[0, 1, 2, 3].map((n) => (
                    <Pill
                        key={n}
                        active={d.decimals === n}
                        onClick={() => patch({ decimals: n })}
                        data={{ 'data-aura-setup-decimals': String(n) }}
                    >
                        {n}
                    </Pill>
                ))}
            </div>
            <Hint>{t('setup.numbers.decimalsHint')}</Hint>
            <Label>{t('setup.numbers.format')}</Label>
            <div className="flex gap-2 flex-wrap">
                {NUMBER_FORMATS.map((f) => (
                    <Pill
                        key={f}
                        active={d.numberFormat === f}
                        onClick={() => patch({ numberFormat: f })}
                        data={{ 'data-aura-setup-number-format': f }}
                    >
                        {NUMBER_FORMAT_SAMPLES[f]}
                    </Pill>
                ))}
            </div>
            <Hint>{t('setup.numbers.formatHint')}</Hint>
        </WithPreview>
    );
}
