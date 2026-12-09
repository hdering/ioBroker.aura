/**
 * Editor block "Kreismenü" (#815) — the shared `circle*` options of every widget
 * that offers `layout: 'circle'` (shutter, thermostat, enum). The widget hands in
 * what only it knows: the intro line, the entries for the order list and what the
 * round button shows without an own icon.
 */
import type { ReactNode } from 'react';
import { SubGroup } from './ConfigSection';
import { CircleOrderEditor } from './CircleOrderEditor';
import { IconButton } from './ConditionEditor';
import { useT } from '../../i18n';

const hint: React.CSSProperties = { color: 'var(--text-secondary)' };
const inputCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none font-mono';
const inputStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};

/**
 * Does the widget draw its circle menu — as the circle layout or as a
 * 'circle-menu' cell of its custom grid (#838)? Then the settings below apply.
 */
export function showsCircleMenu(layout: string | undefined, o: Record<string, unknown>): boolean {
    if (layout === 'circle') return true;
    if (layout !== 'custom') return false;
    const g = o.customGrid as { cells?: unknown[] } | unknown[] | undefined;
    const cells = Array.isArray(g) ? g : (g?.cells ?? []);
    return cells.some((c) => (c as { type?: string; componentKey?: string })?.componentKey === 'circle-menu');
}

/**
 * "Große Anzeige" (#864): thermostat dial / circle menu and the room climate's
 * circle menu draw either the setpoint or the measured temperature large.
 */
export function PrimaryValueSelect({
    o,
    setO,
}: {
    o: Record<string, unknown>;
    setO: (patch: Record<string, unknown>) => void;
}) {
    const t = useT();
    return (
        <div data-aura-primary-value="">
            <label className="text-[11px] mb-1 block" style={hint}>
                {t('cfg.circleMenu.primaryValue')}
            </label>
            <select
                value={o.primaryValue === 'actual' ? 'actual' : 'setpoint'}
                onChange={(e) => setO({ primaryValue: e.target.value === 'actual' ? 'actual' : undefined })}
                className={inputCls}
                style={inputStyle}
            >
                <option value="setpoint">{t('cfg.circleMenu.setpoint')}</option>
                <option value="actual">{t('cfg.circleMenu.actual')}</option>
            </select>
            <p className="text-[10px] mt-0.5" style={hint}>
                {t('cfg.circleMenu.primaryValueHint')}
            </p>
        </div>
    );
}

/** Right end of the button-size slider = no fixed size: the button fills the widget. */
const TRIGGER_MAX = 400;

function ToggleRow({ label, text, on, toggle }: { label: string; text: string; on: boolean; toggle: () => void }) {
    return (
        <div className="flex items-start justify-between gap-2">
            <div>
                <label className="text-[11px] block" style={hint}>
                    {label}
                </label>
                <p className="text-[10px]" style={hint}>
                    {text}
                </p>
            </div>
            <button
                onClick={toggle}
                className="relative w-9 h-5 rounded-full transition-colors shrink-0 mt-0.5"
                style={{ background: on ? 'var(--accent)' : 'var(--app-border)' }}
            >
                <span
                    className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                    style={{ left: on ? '18px' : '2px' }}
                />
            </button>
        </div>
    );
}

function SliderRow({
    label,
    shown,
    value,
    min,
    max,
    step,
    onChange,
    note,
}: {
    label: string;
    shown: string;
    value: number;
    min: number;
    max: number;
    step: number;
    onChange: (n: number) => void;
    note?: string;
}) {
    return (
        <div>
            <div className="flex items-center justify-between mb-1">
                <label className="text-[11px]" style={hint}>
                    {label}
                </label>
                <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {shown}
                </span>
            </div>
            <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={value}
                onChange={(e) => onChange(Number(e.target.value))}
                className="w-full h-1"
                style={{ accentColor: 'var(--accent)' }}
            />
            {note && (
                <p className="text-[10px] mt-0.5" style={hint}>
                    {note}
                </p>
            )}
        </div>
    );
}

export function CircleMenuSettings({
    o,
    setO,
    intro,
    entries,
    iconPlaceholder,
    widgetIconFallback = true,
    extra,
    centerToggle,
}: {
    o: Record<string, unknown>;
    setO: (patch: Record<string, unknown>) => void;
    /** One line on what the circle holds for this widget. */
    intro: ReactNode;
    /** Entries in default order for `circleOrder`; unset = the widget keeps its own order (no list). */
    entries?: { key: string; label: string }[];
    /** What the round button shows while neither `circleIcon` nor the widget icon is set. */
    iconPlaceholder: string;
    /** The widget icon stands in for an unset `circleIcon` (off where something else comes first). */
    widgetIconFallback?: boolean;
    /** Widget-specific rows right below the intro. */
    extra?: ReactNode;
    /** Offer `circleCenter` — the setpoint in the middle of the open menu (thermostat, room climate). */
    centerToggle?: boolean;
}) {
    const t = useT();
    const widgetIcon = widgetIconFallback ? (o.icon as string) || undefined : undefined;
    const triggerSize = (o.circleTriggerSize as number) || TRIGGER_MAX;
    const itemSize = (o.circleItemSize as number) || 48;
    return (
        <SubGroup title={t('wf.edit.layout.circle')} className="aura-circle-settings">
            <p className="text-[10px]" style={hint}>
                {intro}
            </p>
            {extra}
            <div>
                <label className="text-[11px] mb-1 block" style={hint}>
                    {t('cfg.circleMenu.direction')}
                </label>
                <select
                    value={(o.circleDirection as string) || 'auto'}
                    onChange={(e) => setO({ circleDirection: e.target.value === 'auto' ? undefined : e.target.value })}
                    className={inputCls}
                    style={inputStyle}
                >
                    <option value="auto">{t('common.auto')}</option>
                    <option value="full">{t('cfg.circleMenu.dirFull')}</option>
                    <option value="top">{t('cfg.circleMenu.dirTop')}</option>
                    <option value="right">{t('cfg.circleMenu.dirRight')}</option>
                    <option value="bottom">{t('cfg.circleMenu.dirBottom')}</option>
                    <option value="left">{t('cfg.circleMenu.dirLeft')}</option>
                </select>
            </div>
            {entries && (
                <CircleOrderEditor
                    entries={entries}
                    order={o.circleOrder}
                    onChange={(circleOrder) => setO({ circleOrder })}
                    hidden={o.circleHidden}
                    onHiddenChange={(circleHidden) => setO({ circleHidden })}
                />
            )}
            {centerToggle && (
                <ToggleRow
                    label={t('cfg.circleMenu.center')}
                    text={t('cfg.circleMenu.centerHint')}
                    on={o.circleCenter !== false}
                    toggle={() => setO({ circleCenter: o.circleCenter === false ? undefined : false })}
                />
            )}
            <div>
                <label className="text-[11px] mb-1 block" style={hint}>
                    {t('cfg.circleMenu.icon')}
                </label>
                <div className="flex items-center gap-2" data-aura-circle-icon="">
                    <IconButton
                        value={(o.circleIcon as string) || undefined}
                        fallback={widgetIcon}
                        placeholder={widgetIcon ? t('cgc.widgetIcon') : iconPlaceholder}
                        onChange={(circleIcon) => setO({ circleIcon })}
                    />
                </div>
            </div>
            <SliderRow
                label={t('cfg.circleMenu.triggerSize')}
                shown={o.circleTriggerSize ? `${triggerSize} px` : t('cfg.circleMenu.widgetSize')}
                value={triggerSize}
                min={40}
                max={TRIGGER_MAX}
                step={4}
                onChange={(n) => setO({ circleTriggerSize: n >= TRIGGER_MAX ? undefined : n })}
                note={t('cfg.circleMenu.triggerSizeHint')}
            />
            <SliderRow
                label={t('cfg.circleMenu.itemSize')}
                shown={`${itemSize} px`}
                value={itemSize}
                min={32}
                max={96}
                step={2}
                onChange={(n) => setO({ circleItemSize: n })}
            />
            <ToggleRow
                label={t('cfg.circleMenu.keepOpen')}
                text={t('cfg.circleMenu.keepOpenHint')}
                on={!!o.circleKeepOpen}
                toggle={() => setO({ circleKeepOpen: !o.circleKeepOpen })}
            />
            <ToggleRow
                label={t('cfg.circleMenu.shade')}
                text={t('cfg.circleMenu.shadeHint')}
                on={o.circleShade !== false}
                toggle={() => setO({ circleShade: o.circleShade === false ? undefined : false })}
            />
        </SubGroup>
    );
}
