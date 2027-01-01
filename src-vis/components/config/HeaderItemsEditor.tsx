/**
 * Editor of a widget's header items (issue #676) — opened from Darstellung →
 * „Kopfzeile“ in its own popup. A slot map on top (tap a slot = new item there),
 * the item list below. See utils/headerItems for slots, sources and visibility.
 */
import { Fragment, useState, type ReactNode } from 'react';
import {
    ArrowDown,
    ArrowUp,
    ChevronDown,
    Database,
    Gauge,
    Power,
    MousePointerClick,
    Plus,
    Shapes,
    Trash2,
    Type,
    type LucideIcon,
} from 'lucide-react';
import { DatapointPicker } from './DatapointPicker';
import { IconPickerModal } from './IconPickerModal';
import { ClauseList, ColorField } from './ConditionEditor';
import {
    DEFAULT_HEADER_SLOT,
    HEADER_SLOTS,
    groupBySlot,
    hasStatusValues,
    headerButtonOptions,
    headerSourceCtx,
    newHeaderItem,
    itemUsesTimer,
    timerStatusItems,
    widgetValueOptions,
    type IconPlace,
} from '../../utils/headerItems';
import type {
    WidgetHeaderItem,
    WidgetHeaderShow,
    WidgetHeaderSource,
    WidgetHeaderSlot,
    WidgetConfig,
} from '../../types';
import { useT, type TranslationKey } from '../../i18n';
import { AuraIcon } from '../common/AuraIcon';
import { getWidgetIcon } from '../../utils/widgetIconMap';

const inputStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};
const cls = 'text-xs rounded-lg px-2 py-1.5 focus:outline-none';
const labelCls = 'text-[10px] w-16 shrink-0';

const SOURCES: WidgetHeaderSource[] = ['dp', 'widget', 'text', 'action', 'button'];
const SHOWS: WidgetHeaderShow[] = ['always', 'collapsed', 'expanded'];

const slotKey = (s: WidgetHeaderSlot) => `hdr.slot.${s}` as TranslationKey;

const SLOT_ALIGN: Record<WidgetHeaderSlot, 'left' | 'center' | 'right'> = {
    'r1-left': 'left',
    'r1-center': 'center',
    'r1-right': 'right',
    'r2-left': 'left',
    'r2-center': 'center',
    'r2-right': 'right',
};

/** Tint and symbol per source in the item list and the map — like the roles of the energy flow nodes. */
export const SOURCE_TINT: Record<WidgetHeaderSource, string> = {
    dp: '#3b82f6',
    widget: '#8b5cf6',
    text: '#f59e0b',
    action: '#64748b',
    button: '#10b981',
};
const SOURCE_ICON: Record<WidgetHeaderSource, LucideIcon> = {
    dp: Database,
    widget: Gauge,
    text: Type,
    action: MousePointerClick,
    button: Power,
};

/** The header as a 3 × 2 grid with the one slot marked, as the group heading's glyph. */
function SlotGlyph({ slot }: { slot: WidgetHeaderSlot }) {
    const col = { left: 0, center: 1, right: 2 }[SLOT_ALIGN[slot]];
    const row = slot.startsWith('r2-') ? 1 : 0;
    return (
        <svg width={18} height={12} viewBox="0 0 18 12" aria-hidden className="shrink-0">
            <rect
                x={0.6}
                y={0.6}
                width={16.8}
                height={10.8}
                rx={2}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.1}
            />
            <line x1={0.6} y1={6} x2={17.4} y2={6} stroke="currentColor" strokeWidth={0.6} opacity={0.5} />
            <rect x={1.6 + col * 5} y={1.6 + row * 5} width={4.8} height={3.8} rx={1} fill="var(--accent)" />
        </svg>
    );
}

/** One-line summary of an item for the slot map. */
function itemSummary(item: WidgetHeaderItem, t: ReturnType<typeof useT>, config: WidgetConfig): string {
    if (item.source === 'dp') return item.dp?.split('.').pop() || t('hdr.src.dp');
    if (item.source === 'text') return item.text || t('hdr.src.text');
    if (item.source === 'action') return t('hdr.src.action');
    if (item.source === 'button')
        return item.button ? t(`hdr.button.${item.button}` as TranslationKey) : t('hdr.src.button');
    const opt = widgetValueOptions(config).find((o) => o.key === item.widgetValue);
    // The explanation in brackets helps in the picker; on the card and the map it is noise.
    const label = opt ? t(opt.labelKey).replace(/\s*\([^)]*\)\s*$/, '') : '';
    return opt ? (opt.detail ? `${label} ${opt.detail}` : label) : t('hdr.src.widget');
}

/**
 * One settings line — title, icon, an item's icon, an item's text — on a shared grid,
 * so switch, symbol, colour and size stand in one column in every line (#725):
 *
 *   label | switch | symbol | colour | size
 *
 * An empty cell keeps its width, so a line without a switch still lines up.
 */
const lineGrid: React.CSSProperties = {
    display: 'grid',
    gridTemplateColumns: '64px 28px 56px 220px minmax(140px, 1fr)',
    columnGap: 12,
    alignItems: 'center',
};

function SettingsLine({
    label,
    toggle,
    symbol,
    colorCell,
    sizeCell,
    ...rest
}: {
    label: ReactNode;
    toggle?: ReactNode;
    symbol?: ReactNode;
    colorCell?: ReactNode;
    sizeCell?: ReactNode;
} & React.HTMLAttributes<HTMLDivElement>) {
    return (
        <div style={lineGrid} {...rest}>
            <span className={labelCls} style={{ color: 'var(--text-secondary)' }}>
                {label}
            </span>
            <span className="flex items-center">{toggle}</span>
            <span className="flex items-center gap-1.5">{symbol}</span>
            <span className="min-w-0">{colorCell}</span>
            <span className="min-w-0">{sizeCell}</span>
        </div>
    );
}

/**
 * A px size as a slider, like the widget symbol's own size under Darstellung. It drags
 * on a local draft and commits on release — every commit serialises the dashboard.
 * Unset = the item's default size; ↩ goes back to it.
 */
function SizeSlider({
    label,
    value,
    fallback,
    min,
    max,
    step = 1,
    onChange,
    testId,
    autoText,
}: {
    label: string;
    value: number | undefined;
    fallback: number;
    min: number;
    max: number;
    step?: number;
    onChange: (v: number | undefined) => void;
    testId: string;
    /** Shown instead of the px value while unset — for a size the widget picks itself. */
    autoText?: string;
}) {
    const t = useT();
    const [draft, setDraft] = useState<number | null>(null);
    const shown = draft ?? value ?? fallback;
    const commit = () => {
        if (draft === null) return;
        onChange(draft);
        setDraft(null);
    };
    return (
        <label className="flex items-center gap-1.5 min-w-0" data-header-item-size={testId}>
            <span className={labelCls} style={{ color: 'var(--text-secondary)' }}>
                {label}
            </span>
            <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={shown}
                onChange={(e) => setDraft(Number(e.target.value))}
                onPointerUp={commit}
                onKeyUp={commit}
                onBlur={commit}
                className="h-1 flex-1 min-w-0"
            />
            <span
                className="text-[10px] w-9 text-right tabular-nums shrink-0"
                style={{
                    color: value === undefined && draft === null ? 'var(--text-secondary)' : 'var(--text-primary)',
                }}
            >
                {autoText && value === undefined && draft === null ? autoText : `${shown} px`}
            </span>
            <button
                onClick={(e) => {
                    e.preventDefault();
                    setDraft(null);
                    onChange(undefined);
                }}
                className="text-[10px] px-0.5 hover:opacity-70 shrink-0"
                style={{ color: 'var(--text-secondary)', visibility: value === undefined ? 'hidden' : undefined }}
                title={t('common.auto')}
            >
                ↩
            </button>
        </label>
    );
}

/** What the widget's own title and symbol allow — Darstellung used to carry these (#725). */
export interface HeaderHeadProps {
    iconAllowed: boolean;
    titleAllowed: boolean;
    /** The symbol can be chosen (the window contact draws its own). */
    iconPickable: boolean;
    /** Own colour / size for title and icon (not on a group — its children would inherit them). */
    styleAllowed?: boolean;
    /** The widget draws a divider under its header (list-like widgets): option headerDivider. */
    dividerAllowed?: boolean;
    /** Title and symbol stay off until switched on (the menu had no header before #949). */
    offByDefault?: boolean;
    /** Writes plain widget options: showIcon, icon, iconSize, iconColor, showTitle, titleColor, titleSize. */
    onChange: (patch: Record<string, unknown>) => void;
}

function Toggle({ on, onFlip, attr }: { on: boolean; onFlip: () => void; attr: string }) {
    return (
        <button
            onClick={onFlip}
            className="relative w-7 h-4 rounded-full transition-colors shrink-0"
            style={{ background: on ? 'var(--accent)' : 'var(--app-border)' }}
            data-display-toggle={attr}
        >
            <span
                className="absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform"
                style={{ left: on ? '14px' : '2px' }}
            />
        </button>
    );
}

/**
 * The widget's own title and symbol: on/off, the symbol and its size. Where they sit
 * is set on the map above; everything about the header lives in this one dialog.
 */
function HeadRows({
    config,
    head,
    defaultIcon,
}: {
    config: WidgetConfig;
    head: HeaderHeadProps;
    defaultIcon?: LucideIcon;
}) {
    const t = useT();
    const o = config.options ?? {};
    const [pickerOpen, setPickerOpen] = useState(false);
    const iconOn = head.offByDefault ? o.showIcon === true : o.showIcon !== false;
    const titleOn = head.offByDefault ? o.showTitle === true : o.showTitle !== false;
    const styled = head.styleAllowed !== false;
    const Icon = getWidgetIcon(o.icon as string | undefined, defaultIcon ?? Shapes) ?? Shapes;
    return (
        <div
            className="rounded-xl p-2.5 space-y-2"
            style={{ background: 'var(--app-surface)', border: '1px solid var(--app-border)' }}
            data-header-head=""
        >
            {head.iconAllowed && (
                <SettingsLine
                    data-head-icon=""
                    label={t('hdr.icon')}
                    toggle={<Toggle on={iconOn} onFlip={() => head.onChange({ showIcon: !iconOn })} attr="icon" />}
                    symbol={
                        iconOn &&
                        head.iconPickable && (
                            <button
                                onClick={() => setPickerOpen(true)}
                                className="w-7 h-7 shrink-0 flex items-center justify-center rounded-lg hover:opacity-80"
                                style={inputStyle}
                                title={(o.icon as string | undefined) ?? t('hdr.pickIcon')}
                                aria-label={t('hdr.pickIcon')}
                                data-icon-pick=""
                            >
                                <Icon size={15} />
                            </button>
                        )
                    }
                    colorCell={
                        iconOn &&
                        styled && (
                            <ColorField
                                label={t('hdr.iconColor')}
                                value={o.iconColor as string | undefined}
                                onChange={(v) => head.onChange({ iconColor: v })}
                            />
                        )
                    }
                    sizeCell={
                        iconOn && (
                            <SizeSlider
                                label={t('hdr.iconSize')}
                                value={o.iconSize as number | undefined}
                                fallback={20}
                                min={12}
                                max={256}
                                step={4}
                                onChange={(v) => head.onChange({ iconSize: v })}
                                testId="main-icon"
                            />
                        )
                    }
                />
            )}
            {head.titleAllowed && (
                <SettingsLine
                    data-head-title=""
                    label={t('hdr.chip.title')}
                    toggle={<Toggle on={titleOn} onFlip={() => head.onChange({ showTitle: !titleOn })} attr="title" />}
                    colorCell={
                        titleOn &&
                        styled && (
                            <ColorField
                                label={t('hdr.iconColor')}
                                value={o.titleColor as string | undefined}
                                onChange={(v) => head.onChange({ titleColor: v })}
                            />
                        )
                    }
                    sizeCell={
                        titleOn &&
                        styled && (
                            <SizeSlider
                                label={t('hdr.iconSize')}
                                value={Number(o.titleSize) || undefined}
                                fallback={14}
                                min={8}
                                max={48}
                                onChange={(v) => head.onChange({ titleSize: v })}
                                testId="title"
                                autoText={t('common.auto')}
                            />
                        )
                    }
                />
            )}
            {head.dividerAllowed && (
                <SettingsLine
                    data-head-divider=""
                    label={t('hdr.divider')}
                    toggle={
                        <Toggle
                            on={o.headerDivider !== false}
                            onFlip={() =>
                                head.onChange({ headerDivider: o.headerDivider === false ? undefined : false })
                            }
                            attr="divider"
                        />
                    }
                />
            )}
            {pickerOpen && (
                <IconPickerModal
                    current={(o.icon as string | undefined) ?? ''}
                    onSelect={(name) => {
                        head.onChange({ icon: name || undefined });
                        setPickerOpen(false);
                    }}
                    onClose={() => setPickerOpen(false)}
                />
            )}
        </div>
    );
}

function ItemRow({
    item,
    config,
    hasClickAction,
    titleCentered,
    index,
    count,
    open,
    onToggle,
    onChange,
    onDelete,
    onMove,
}: {
    item: WidgetHeaderItem;
    config: WidgetConfig;
    hasClickAction: boolean;
    /** titleAlign 'center': a centre item picks its side of the title. */
    titleCentered: boolean;
    /** Position within its slot — the arrows order inside one slot. */
    index: number;
    count: number;
    /** The card shows its settings. */
    open: boolean;
    onToggle: () => void;
    onChange: (item: WidgetHeaderItem) => void;
    onDelete: () => void;
    onMove: (dir: -1 | 1) => void;
}) {
    const t = useT();
    const [pickerFor, setPickerFor] = useState<'dp' | 'text' | null>(null);
    const [iconOpen, setIconOpen] = useState(false);
    const update = (patch: Partial<WidgetHeaderItem>) => onChange({ ...item, ...patch });
    const valueOptions = widgetValueOptions(config);
    const buttonOptions = headerButtonOptions(config);
    const isList = config.type === 'list' || config.type === 'autolist';

    const numberField = (
        <input
            type="number"
            min={0}
            max={6}
            value={item.decimals ?? ''}
            placeholder={t('hdr.decimalsAuto')}
            onChange={(e) => update({ decimals: e.target.value === '' ? undefined : Number(e.target.value) })}
            className={`${cls} w-20 shrink-0`}
            style={inputStyle}
            title={t('hdr.decimals')}
            data-header-item-decimals=""
        />
    );
    const unitField = (
        <input
            type="text"
            value={item.unit ?? ''}
            placeholder={t('hdr.unit')}
            onChange={(e) => update({ unit: e.target.value || undefined })}
            className={`${cls} w-20 shrink-0`}
            style={inputStyle}
            data-header-item-unit=""
        />
    );

    const tint = item.color || item.iconColor || SOURCE_TINT[item.source];
    const SrcIcon = SOURCE_ICON[item.source];
    const showKey = `hdr.show.${item.show ?? 'always'}` as TranslationKey;
    const iconBtn = 'w-7 h-7 rounded-md flex items-center justify-center shrink-0 hover:opacity-80 disabled:opacity-25';

    return (
        <div
            className="aura-header-item-card rounded-lg overflow-hidden"
            style={{
                background: 'var(--app-surface)',
                border: `1px solid ${open ? 'var(--accent)' : 'var(--app-border)'}`,
            }}
            data-header-item-row={item.id}
            data-open={open ? 'true' : undefined}
        >
            <div className="flex items-center gap-2 px-2 py-1.5">
                <button
                    type="button"
                    onClick={onToggle}
                    className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 hover:opacity-80"
                    style={{ background: `color-mix(in srgb, ${tint} 16%, transparent)`, color: tint }}
                    title={t(`hdr.src.${item.source}` as TranslationKey)}
                    data-header-item-tint={item.source}
                >
                    {item.icon && item.source !== 'action' ? (
                        <AuraIcon icon={item.icon} width={15} height={15} />
                    ) : (
                        <SrcIcon size={15} />
                    )}
                </button>
                <button
                    type="button"
                    onClick={onToggle}
                    className="flex-1 min-w-0 text-left"
                    data-header-item-toggle=""
                >
                    <span className="block text-xs font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                        {itemSummary(item, t, config)}
                    </span>
                    <span className="block text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                        {t(`hdr.src.${item.source}` as TranslationKey)}
                        {' · '}
                        {t(showKey)}
                        {item.chip ? ` · ${t('hdr.chip')}` : ''}
                        {Array.isArray(item.clauses) ? ` · ${t('hdr.cond')}` : ''}
                    </span>
                </button>
                <button
                    type="button"
                    onClick={() => onMove(-1)}
                    disabled={index === 0}
                    className={iconBtn}
                    style={{ color: 'var(--text-secondary)' }}
                    title={t('hdr.moveUp')}
                >
                    <ArrowUp size={14} />
                </button>
                <button
                    type="button"
                    onClick={() => onMove(1)}
                    disabled={index === count - 1}
                    className={iconBtn}
                    style={{ color: 'var(--text-secondary)' }}
                    title={t('hdr.moveDown')}
                >
                    <ArrowDown size={14} />
                </button>
                <button
                    type="button"
                    onClick={onDelete}
                    className={iconBtn}
                    style={{ color: 'var(--text-secondary)' }}
                    title={t('common.delete')}
                    data-header-item-delete=""
                >
                    <Trash2 size={14} />
                </button>
                <button type="button" onClick={onToggle} className={iconBtn} style={{ color: 'var(--text-secondary)' }}>
                    <ChevronDown
                        size={15}
                        style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform .15s' }}
                    />
                </button>
            </div>
            {open && (
                <div className="space-y-2 px-3 pt-3 pb-3" style={{ borderTop: '1px solid var(--app-border)' }}>
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <select
                            value={item.source}
                            onChange={(e) => {
                                const source = e.target.value as WidgetHeaderSource;
                                // A button needs its kind — the first the widget offers.
                                update(
                                    source === 'button'
                                        ? { source, button: item.button ?? buttonOptions[0] }
                                        : { source, button: undefined },
                                );
                            }}
                            className={cls}
                            style={inputStyle}
                            data-header-item-source=""
                        >
                            {SOURCES.map((s) => (
                                <option
                                    key={s}
                                    value={s}
                                    disabled={
                                        (s === 'widget' && !valueOptions.length) ||
                                        (s === 'action' && !hasClickAction) ||
                                        (s === 'button' && !buttonOptions.length && item.source !== 'button')
                                    }
                                >
                                    {t(`hdr.src.${s}` as TranslationKey)}
                                </option>
                            ))}
                        </select>
                        <select
                            value={item.slot}
                            onChange={(e) => update({ slot: e.target.value as WidgetHeaderSlot })}
                            className={cls}
                            style={inputStyle}
                            data-header-item-slot=""
                        >
                            {HEADER_SLOTS.map((s) => (
                                <option key={s} value={s}>
                                    {t(slotKey(s))}
                                </option>
                            ))}
                        </select>
                        {titleCentered && (item.slot === 'r1-center' || item.slot === 'r2-center') && (
                            // Below the title is the second row's centre — one place, so height and
                            // aura_measure keep counting it as row 2.
                            <select
                                value={item.slot === 'r2-center' ? 'below' : (item.titleSide ?? 'after')}
                                onChange={(e) => {
                                    const v = e.target.value;
                                    update(
                                        v === 'below'
                                            ? { slot: 'r2-center', titleSide: undefined }
                                            : { slot: 'r1-center', titleSide: v === 'before' ? 'before' : undefined },
                                    );
                                }}
                                className={cls}
                                style={inputStyle}
                                title={t('hdr.titleSide')}
                                data-header-item-title-side=""
                            >
                                <option value="before">{t('hdr.titleSide.before')}</option>
                                <option value="after">{t('hdr.titleSide.after')}</option>
                                <option value="below">{t('hdr.titleSide.below')}</option>
                            </select>
                        )}
                        <select
                            value={item.show ?? 'always'}
                            onChange={(e) => {
                                const v = e.target.value as WidgetHeaderShow;
                                update({ show: v === 'always' ? undefined : v });
                            }}
                            className={cls}
                            style={inputStyle}
                            data-header-item-show=""
                        >
                            {SHOWS.map((s) => (
                                <option key={s} value={s}>
                                    {t(`hdr.show.${s}` as TranslationKey)}
                                </option>
                            ))}
                        </select>
                    </div>

                    {item.source === 'dp' && (
                        <div className="flex items-center gap-1.5">
                            <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>
                                {t('hdr.src.dp')}
                            </label>
                            <input
                                type="text"
                                value={item.dp ?? ''}
                                onChange={(e) => update({ dp: e.target.value || undefined })}
                                placeholder={t('cond.datapointId')}
                                className={`${cls} flex-1 min-w-0 font-mono`}
                                style={inputStyle}
                                data-header-item-dp=""
                            />
                            <button
                                onClick={() => setPickerFor('dp')}
                                className="px-1.5 h-[30px] rounded-lg hover:opacity-80 shrink-0"
                                style={inputStyle}
                                title={t('hdr.pickDp')}
                            >
                                <Database size={11} />
                            </button>
                            {numberField}
                            {unitField}
                        </div>
                    )}

                    {item.source === 'widget' && (
                        <div className="flex items-center gap-1.5">
                            <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>
                                {t('hdr.value')}
                            </label>
                            <select
                                value={item.widgetValue ?? ''}
                                onChange={(e) => update({ widgetValue: e.target.value || undefined })}
                                className={`${cls} flex-1 min-w-0`}
                                style={inputStyle}
                                data-header-item-value=""
                            >
                                <option value="">{t('hdr.valuePick')}</option>
                                {valueOptions.map((o) => (
                                    <option key={o.key} value={o.key}>
                                        {o.detail ? `${t(o.labelKey)} ${o.detail}` : t(o.labelKey)}
                                    </option>
                                ))}
                            </select>
                            {item.widgetValue !== 'list:count' &&
                                item.widgetValue !== 'list:active' &&
                                !(item.widgetValue ?? '').startsWith('status:') &&
                                numberField}
                            {unitField}
                        </div>
                    )}

                    {item.source === 'text' && (
                        <div className="space-y-1">
                            <div className="flex items-center gap-1.5">
                                <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>
                                    {t('hdr.src.text')}
                                </label>
                                <input
                                    type="text"
                                    value={item.text ?? ''}
                                    onChange={(e) => update({ text: e.target.value || undefined })}
                                    placeholder={t('hdr.textPlaceholder')}
                                    className={`${cls} flex-1 min-w-0`}
                                    style={inputStyle}
                                    data-header-item-text=""
                                />
                                {/* Appends a `{id}` binding instead of replacing the text. */}
                                <button
                                    onClick={() => setPickerFor('text')}
                                    className="px-1.5 h-[30px] rounded-lg hover:opacity-80 shrink-0"
                                    style={inputStyle}
                                    title={t('hdr.insertDp')}
                                >
                                    <Database size={11} />
                                </button>
                            </div>
                            <p className="text-[9px] pl-[72px]" style={{ color: 'var(--text-secondary)' }}>
                                {isList
                                    ? t('hdr.textHintList')
                                    : hasStatusValues(config)
                                      ? t('hdr.textHintStatus')
                                      : config.type === 'timer'
                                        ? t('hdr.textHintTimer')
                                        : t('hdr.textHint')}
                            </p>
                        </div>
                    )}

                    {item.source === 'action' && (
                        <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                            {hasClickAction ? t('hdr.actionHint') : t('hdr.actionNone')}
                        </p>
                    )}

                    {item.source === 'button' && (
                        <div className="space-y-1">
                            <div className="flex items-center gap-1.5">
                                <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>
                                    {t('hdr.buttonKind')}
                                </label>
                                <select
                                    value={item.button ?? ''}
                                    onChange={(e) =>
                                        update({ button: (e.target.value || undefined) as WidgetHeaderItem['button'] })
                                    }
                                    className={`${cls} flex-1 min-w-0`}
                                    style={inputStyle}
                                    data-header-item-button=""
                                >
                                    {!item.button && <option value="">{t('hdr.valuePick')}</option>}
                                    {[...new Set([...buttonOptions, ...(item.button ? [item.button] : [])])].map(
                                        (b) => (
                                            <option key={b} value={b}>
                                                {t(`hdr.button.${b}` as TranslationKey)}
                                            </option>
                                        ),
                                    )}
                                </select>
                                <input
                                    type="text"
                                    value={item.text ?? ''}
                                    onChange={(e) => update({ text: e.target.value || undefined })}
                                    placeholder={t('statusOverview.btn.allOff')}
                                    className={`${cls} w-32 shrink-0`}
                                    style={inputStyle}
                                    title={t('hdr.buttonLabel')}
                                    data-header-item-button-label=""
                                />
                            </div>
                            <p className="text-[9px] pl-[72px]" style={{ color: 'var(--text-secondary)' }}>
                                {buttonOptions.length ? t('hdr.buttonHint.lightsOff') : t('hdr.buttonNone')}
                            </p>
                        </div>
                    )}

                    {item.source === 'action' ? (
                        <SettingsLine
                            label={t('hdr.icon')}
                            colorCell={
                                <ColorField
                                    label={t('hdr.color')}
                                    value={item.color}
                                    onChange={(v) => update({ color: v })}
                                />
                            }
                        />
                    ) : (
                        <>
                            {/* Icon and text each take their own colour and size; an unset icon
                        colour follows the text colour. Same order as the widget's own
                        icon and title above. */}
                            <SettingsLine
                                data-header-item-icon-row=""
                                label={t('hdr.icon')}
                                symbol={
                                    <>
                                        <button
                                            onClick={() => setIconOpen(true)}
                                            className="w-7 h-7 shrink-0 rounded-lg hover:opacity-80 flex items-center justify-center"
                                            style={inputStyle}
                                            data-header-item-icon=""
                                        >
                                            {item.icon ? (
                                                <AuraIcon icon={item.icon} width={13} height={13} />
                                            ) : (
                                                <Plus size={11} />
                                            )}
                                        </button>
                                        {item.icon && (
                                            <button
                                                onClick={() =>
                                                    update({
                                                        icon: undefined,
                                                        iconSize: undefined,
                                                        iconColor: undefined,
                                                    })
                                                }
                                                className="hover:opacity-60"
                                                style={{ color: 'var(--text-secondary)' }}
                                            >
                                                <Trash2 size={11} />
                                            </button>
                                        )}
                                    </>
                                }
                                colorCell={
                                    item.icon && (
                                        <ColorField
                                            label={t('hdr.iconColor')}
                                            value={item.iconColor}
                                            onChange={(v) => update({ iconColor: v })}
                                        />
                                    )
                                }
                                sizeCell={
                                    item.icon && (
                                        <SizeSlider
                                            label={t('hdr.iconSize')}
                                            value={item.iconSize}
                                            fallback={13}
                                            min={8}
                                            max={64}
                                            onChange={(v) => update({ iconSize: v })}
                                            testId="icon"
                                        />
                                    )
                                }
                            />
                            <SettingsLine
                                data-header-item-text-row=""
                                label={t('hdr.src.text')}
                                colorCell={
                                    <ColorField
                                        label={t('hdr.iconColor')}
                                        value={item.color}
                                        onChange={(v) => update({ color: v })}
                                    />
                                }
                                sizeCell={
                                    <SizeSlider
                                        label={t('hdr.iconSize')}
                                        value={item.textSize}
                                        fallback={12}
                                        min={8}
                                        max={40}
                                        onChange={(v) => update({ textSize: v })}
                                        testId="text"
                                    />
                                }
                            />
                            {item.source !== 'button' && (
                                <label className="flex items-center gap-2 cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={!!item.chip}
                                        onChange={(e) => update({ chip: e.target.checked || undefined })}
                                        data-header-item-chip=""
                                    />
                                    <span className="text-xs" style={{ color: 'var(--text-primary)' }}>
                                        {t('hdr.chip')}
                                    </span>
                                    <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                        {hasStatusValues(config) ? t('hdr.chipHintStatus') : t('hdr.chipHint')}
                                    </span>
                                </label>
                            )}
                        </>
                    )}

                    {/* Condition (step 4): the item only shows while its clauses hold — same
                clause editor and value sources as markers (own datapoint, list tokens). */}
                    {(() => {
                        const condOn = Array.isArray(item.clauses);
                        const sourceCtx = headerSourceCtx(config);
                        return (
                            <div className="space-y-1.5">
                                <label className="flex items-center gap-2 cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={condOn}
                                        onChange={(e) =>
                                            update(
                                                e.target.checked
                                                    ? { clauses: [], logic: item.logic }
                                                    : { clauses: undefined, logic: undefined },
                                            )
                                        }
                                        data-header-item-cond=""
                                    />
                                    <span className="text-[11px]" style={{ color: 'var(--text-primary)' }}>
                                        {t('hdr.cond')}
                                    </span>
                                </label>
                                {condOn && (
                                    <div
                                        className="space-y-1.5 pl-3 border-l-2"
                                        style={{ borderColor: 'color-mix(in srgb, var(--accent) 27%, transparent)' }}
                                    >
                                        <p className="text-[9px]" style={{ color: 'var(--text-secondary)' }}>
                                            {sourceCtx.ownDp
                                                ? t('badge.visConditionHint')
                                                : t('badge.visConditionHintNoMain')}
                                        </p>
                                        <ClauseList
                                            clauses={item.clauses ?? []}
                                            logic={item.logic ?? 'AND'}
                                            onChange={(next) => update({ clauses: next })}
                                            sourceCtx={sourceCtx}
                                        />
                                    </div>
                                )}
                            </div>
                        );
                    })()}
                </div>
            )}
            {pickerFor && (
                <DatapointPicker
                    currentValue={(pickerFor === 'dp' ? item.dp : '') ?? ''}
                    onSelect={(id, unit) =>
                        pickerFor === 'dp'
                            ? update({ dp: id, unit: item.unit ?? (unit || undefined) })
                            : update({ text: `${item.text ? `${item.text} ` : ''}{${id}}` })
                    }
                    onClose={() => setPickerFor(null)}
                />
            )}
            {iconOpen && (
                <IconPickerModal
                    current={item.icon ?? ''}
                    onSelect={(name) => {
                        update({ icon: name || undefined });
                        setIconOpen(false);
                    }}
                    onClose={() => setIconOpen(false)}
                />
            )}
        </div>
    );
}

/** Title and symbol placement — plain widget options the map writes. */
export interface HeaderLayoutPatch {
    titleAlign?: 'left' | 'center' | 'right';
    iconPlace?: Exclude<IconPlace, 'lead'>;
    titleRow?: 2;
}

type Picked = 'title' | 'icon' | null;
type IconPlaceKey = IconPlace;

export function HeaderItemsEditor({
    items,
    config,
    hasClickAction = false,
    iconFixed = false,
    defaultIcon,
    head,
    onChange,
    onLayoutChange,
}: {
    items: WidgetHeaderItem[];
    config: WidgetConfig;
    /** Whether a click action resolves for the widget — the 'action' source needs one. */
    hasClickAction?: boolean;
    /** The widget draws its symbol in a fixed spot when expanded (no TitleRow in this layout). */
    iconFixed?: boolean;
    /** The type's own symbol, for a widget without options.icon. */
    defaultIcon?: LucideIcon;
    /** Title and symbol settings (on/off, symbol, size). Absent: not shown. */
    head?: HeaderHeadProps;
    onChange: (items: WidgetHeaderItem[]) => void;
    /** Moves title / symbol (titleAlign, iconPlace). Absent: the two tiles are not shown. */
    onLayoutChange?: (patch: HeaderLayoutPatch) => void;
}) {
    const t = useT();
    const bySlot = groupBySlot(items);
    const hasValues = widgetValueOptions(config).length > 0;
    const [openId, setOpenId] = useState<string | null>(null);
    const add = () => {
        const item = newHeaderItem(DEFAULT_HEADER_SLOT, hasValues ? 'widget' : 'dp');
        if (hasValues) item.widgetValue = widgetValueOptions(config)[0].key;
        onChange([...items, item]);
        setOpenId(item.id);
    };
    // Time switch (#1075): the two status entries in one go, when none are there.
    const offerTimerStatus = config.type === 'timer' && !items.some(itemUsesTimer);
    const addTimerStatus = () => onChange([...items, ...timerStatusItems(items)]);
    /** Order only counts within a slot: swap with the neighbour on the same slot. */
    const move = (id: string, dir: -1 | 1) => {
        const i = items.findIndex((x) => x.id === id);
        const same = items.map((x, k) => (x.slot === items[i].slot ? k : -1)).filter((k) => k >= 0);
        const j = same[same.indexOf(i) + dir];
        if (j === undefined) return;
        const next = [...items];
        [next[i], next[j]] = [next[j], next[i]];
        onChange(next);
    };
    const groups = HEADER_SLOTS.map((slot) => ({ slot, list: items.filter((x) => x.slot === slot) })).filter(
        (g) => g.list.length,
    );

    // A centred title stands in the middle of the row and the r1-center items right
    // behind it (TitleRow) — the map shows the row that way.
    const titleCentered = config.options?.titleAlign === 'center';
    const titleAlign = (config.options?.titleAlign as string) ?? 'left';
    const titleRow2 = config.options?.titleRow === 2;
    const titleSlot =
        `${titleRow2 ? 'r2' : 'r1'}-${titleAlign === 'center' || titleAlign === 'right' ? titleAlign : 'left'}` as WidgetHeaderSlot;
    const iconPlace = ((config.options?.iconPlace as string) ?? 'lead') as IconPlaceKey;
    const titleOn = head?.offByDefault ? config.options?.showTitle === true : config.options?.showTitle !== false;
    const iconOn = head?.offByDefault ? config.options?.showIcon === true : config.options?.showIcon !== false;
    const movable = !!onLayoutChange;
    const MapIcon = getWidgetIcon(config.options?.icon as string | undefined, defaultIcon ?? Shapes) ?? Shapes;

    // Title and symbol are tiles: tap (or drag) one, then tap where it goes.
    const [picked, setPicked] = useState<Picked>(null);
    const moveTitle = (slot: WidgetHeaderSlot) => {
        // Row 2 costs the card a row of height, as row-2 items do.
        onLayoutChange?.({ titleAlign: SLOT_ALIGN[slot], titleRow: slot.startsWith('r2-') ? 2 : undefined });
        setPicked(null);
    };
    const moveIcon = (place: IconPlaceKey) => {
        onLayoutChange?.({ iconPlace: place === 'lead' ? undefined : place });
        setPicked(null);
    };

    // Each item as a dot in its source's colour plus its name — the same colour as its card below.
    const summary = (list: WidgetHeaderItem[]) =>
        list.length ? (
            <span className="flex items-center gap-1.5 min-w-0 overflow-hidden">
                {list.map((it) => (
                    <span key={it.id} className="inline-flex items-center gap-1 min-w-0 shrink" data-map-item={it.id}>
                        <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ background: it.color || it.iconColor || SOURCE_TINT[it.source] }}
                        />
                        <span className="truncate">{itemSummary(it, t, config)}</span>
                    </span>
                ))}
            </span>
        ) : null;

    const chip = (kind: 'title' | 'icon') => {
        const on = kind === 'title' ? titleOn : iconOn;
        const active = picked === kind;
        const hint = !on ? t('hdr.chip.hidden') : t(kind === 'title' ? 'hdr.chip.moveTitle' : 'hdr.chip.moveIcon');
        const toggle = () => setPicked(active ? null : kind);
        return (
            <span
                role="button"
                tabIndex={0}
                draggable
                onClick={(e) => {
                    e.stopPropagation();
                    toggle();
                }}
                onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        toggle();
                    }
                }}
                onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', kind);
                    e.dataTransfer.effectAllowed = 'move';
                    setPicked(kind);
                }}
                onDragEnd={() => setPicked(null)}
                className="inline-flex items-center gap-1 min-w-0 shrink rounded-md px-1.5 py-0.5 text-[11px] font-medium"
                style={{
                    cursor: 'grab',
                    background: active ? 'var(--accent)' : 'var(--app-surface)',
                    color: active ? '#fff' : 'var(--text-primary)',
                    border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                    opacity: on ? 1 : 0.45,
                }}
                title={hint}
                data-header-chip={kind}
                data-chip-off={on ? undefined : ''}
            >
                {kind === 'icon' ? (
                    <MapIcon size={12} className="shrink-0" />
                ) : (
                    <span className="truncate">{config.title || t('hdr.chip.title')}</span>
                )}
            </span>
        );
    };

    /** A drop mark for the symbol, shown while the symbol is picked. */
    const iconTarget = (place: IconPlaceKey) =>
        picked === 'icon' ? (
            <span
                role="button"
                tabIndex={0}
                onClick={(e) => {
                    e.stopPropagation();
                    moveIcon(place);
                }}
                onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        moveIcon(place);
                    }
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    moveIcon(place);
                }}
                className="inline-flex items-center justify-center shrink-0 rounded-md w-5 h-5"
                style={{
                    border: '1px dashed var(--accent)',
                    background: 'color-mix(in srgb, var(--accent) 12%, transparent)',
                }}
                title={t(`wf.edit.iconPlace.${place}` as TranslationKey)}
                data-icon-target={place}
            >
                <Plus size={10} style={{ color: 'var(--accent)' }} />
            </span>
        ) : null;
    /** The symbol at a place: the tile itself, or a drop mark while it is being moved. */
    const iconAt = (place: IconPlaceKey) => {
        if (!movable) return null;
        if (iconPlace === place || (place === 'beforeTitle' && iconPlace === titleSlot)) return chip('icon');
        // A slot place in the title's own cell is 'beforeTitle' there.
        if (place === titleSlot) return null;
        return iconTarget(place);
    };

    /** Where the symbol goes when its whole cell is tapped: that cell's place, in front of the title in the title's. */
    const cellIconPlace = (slot: WidgetHeaderSlot): IconPlaceKey =>
        slot === 'r1-left'
            ? 'lead'
            : slot === titleSlot
              ? 'beforeTitle'
              : slot === 'r1-right'
                ? 'trail'
                : (slot as IconPlaceKey);

    const cellContent = (slot: WidgetHeaderSlot): ReactNode[] => {
        const list = bySlot[slot];
        const parts: ReactNode[] = [];
        const titleGroup =
            movable && slot === titleSlot ? [iconAt('beforeTitle'), chip('title'), iconAt('afterTitle')] : [];
        // The symbol can go to every cell (#725): its own place there, or right beside
        // the title in the title's cell.
        if (slot === 'r1-left') parts.push(summary(list), iconAt('lead'), ...titleGroup);
        else if (slot === 'r1-center' && titleGroup.length)
            parts.push(
                summary(list.filter((it) => it.titleSide === 'before')),
                ...titleGroup,
                summary(list.filter((it) => it.titleSide !== 'before')),
            );
        else if (slot === 'r1-center') parts.push(iconAt('r1-center'), summary(list));
        else if (slot === 'r1-right') parts.push(...titleGroup, summary(list), iconAt('trail'));
        else if (slot === 'r2-right') parts.push(summary(list), ...(titleGroup.length ? titleGroup : [iconAt(slot)]));
        else parts.push(...(titleGroup.length ? titleGroup : [iconAt(slot as IconPlaceKey)]), summary(list));
        return parts;
    };

    // The map only shows the places; a tap on a cell lands a picked title or symbol
    // there. New items come from the add button below, as everywhere else.
    const slotCell = (slot: WidgetHeaderSlot) => {
        const titleTarget = picked === 'title' && slot !== titleSlot;
        const iconTargetCell = picked === 'icon';
        const act = () => {
            if (titleTarget) moveTitle(slot);
            else if (iconTargetCell) moveIcon(cellIconPlace(slot));
            else if (picked) setPicked(null);
        };
        return (
            <div
                key={slot}
                role={picked ? 'button' : undefined}
                tabIndex={picked ? 0 : undefined}
                onClick={act}
                onKeyDown={(e) => {
                    if (picked && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        act();
                    }
                }}
                onDragOver={(e) => {
                    if (titleTarget || iconTargetCell) e.preventDefault();
                }}
                onDrop={(e) => {
                    e.preventDefault();
                    if (titleTarget) moveTitle(slot);
                    else if (iconTargetCell) moveIcon(cellIconPlace(slot));
                }}
                className={`min-w-0 rounded-lg px-2 py-1.5 text-left select-none ${picked ? 'hover:opacity-80 cursor-pointer' : ''}`}
                style={{
                    background: titleTarget ? 'color-mix(in srgb, var(--accent) 10%, var(--app-bg))' : 'var(--app-bg)',
                    border: `1px dashed ${titleTarget ? 'var(--accent)' : 'var(--app-border)'}`,
                }}
                title={titleTarget ? t('hdr.chip.titleHere') : undefined}
                data-header-map-slot={slot}
                data-title-target={titleTarget ? '' : undefined}
            >
                <span className="block text-[9px] uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
                    {t(slotKey(slot))}
                </span>
                <span
                    className="flex items-center gap-1 min-w-0 overflow-hidden whitespace-nowrap text-[11px]"
                    style={{ color: 'var(--text-primary)', minHeight: 20 }}
                >
                    {cellContent(slot).map((part, i) => (part ? <Fragment key={i}>{part}</Fragment> : null))}
                </span>
            </div>
        );
    };

    return (
        <div className="p-3 space-y-3" onMouseDown={(e) => e.stopPropagation()} data-header-items-editor="">
            {head && (head.iconAllowed || head.titleAllowed) && (
                <HeadRows config={config} head={head} defaultIcon={defaultIcon} />
            )}

            <div className="space-y-1">
                <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }} data-header-map-hint="">
                    {picked === 'title'
                        ? t('hdr.pickHint.title')
                        : picked === 'icon'
                          ? t('hdr.pickHint.icon')
                          : movable
                            ? t('hdr.mapHintTiles')
                            : t('hdr.mapHint')}
                </p>
                <div className="grid grid-cols-3 gap-1.5" data-title-centered={titleCentered ? '' : undefined}>
                    {HEADER_SLOTS.map((slot) => slotCell(slot))}
                </div>
                {titleCentered && (
                    <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                        {t('hdr.centerHint')}
                    </p>
                )}
                {movable && iconFixed && iconOn && (
                    <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }} data-icon-fixed-hint="">
                        {t('hdr.iconFixedHint')}
                    </p>
                )}
            </div>

            {items.length === 0 && (
                <p className="text-xs text-center py-2" style={{ color: 'var(--text-secondary)' }}>
                    {t('hdr.empty')}
                </p>
            )}

            {groups.map((g) => (
                <div key={g.slot} className="aura-header-item-group space-y-1.5" data-header-group={g.slot}>
                    <div
                        className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide"
                        style={{ color: 'var(--text-secondary)' }}
                    >
                        <SlotGlyph slot={g.slot} />
                        {t(slotKey(g.slot))}
                        <span className="font-normal opacity-70">· {g.list.length}</span>
                    </div>
                    {g.list.map((item, i) => (
                        <ItemRow
                            key={item.id}
                            item={item}
                            config={config}
                            hasClickAction={hasClickAction}
                            titleCentered={titleCentered}
                            index={i}
                            count={g.list.length}
                            open={openId === item.id}
                            onToggle={() => setOpenId(openId === item.id ? null : item.id)}
                            onChange={(next) => onChange(items.map((x) => (x.id === next.id ? next : x)))}
                            onDelete={() => onChange(items.filter((x) => x.id !== item.id))}
                            onMove={(dir) => move(item.id, dir)}
                        />
                    ))}
                </div>
            ))}

            <button
                onClick={() => add()}
                className="w-full flex items-center justify-center gap-1.5 py-2 text-xs rounded-xl hover:opacity-80"
                style={{
                    background: 'var(--app-surface)',
                    color: 'var(--accent)',
                    border: '1px dashed color-mix(in srgb, var(--accent) 35%, transparent)',
                }}
                data-header-item-add=""
            >
                <Plus size={13} /> {t('hdr.add')}
            </button>

            {offerTimerStatus && (
                <button
                    onClick={addTimerStatus}
                    className="w-full flex items-center justify-center gap-1.5 py-2 text-xs rounded-xl hover:opacity-80"
                    style={{
                        background: 'var(--app-surface)',
                        color: 'var(--accent)',
                        border: '1px dashed color-mix(in srgb, var(--accent) 35%, transparent)',
                    }}
                    title={t('hdr.addTimerStatusHint')}
                    data-header-item-add-timer=""
                >
                    <Plus size={13} /> {t('hdr.addTimerStatus')}
                </button>
            )}

            <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                {t('hdr.foldHint')}
            </p>
        </div>
    );
}
