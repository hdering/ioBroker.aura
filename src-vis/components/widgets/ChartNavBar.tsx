/**
 * Paging bar of the chart widgets (issue #871): the date button shows the window and opens the
 * browser's date picker, ‹ › step by the active chip, ⇥ jumps to the current window (lit there; a
 * second click returns to the rolling range). `Gesamt` has no window to page through, so the controls
 * grey out rather than disappear. With a free range (#931) the date button opens a from–to panel
 * instead. State and logic: hooks/useChartNav.
 */
import { useCallback, useRef, useState } from 'react';
import { ArrowRightToLine, CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useT } from '../../i18n';
import type { ChartNav } from '../../hooks/useChartNav';
import {
    dayOfRef,
    dayStart,
    isDaySpan,
    isoDay,
    navWindow,
    shiftBy,
    todayRef,
    type NavWindow,
    type NavSpan,
} from '../../utils/chartNav';
import { rangeLabel, type RangeChip } from '../../utils/rangeChips';
import { DateTimeInput, openNativePicker } from '../common/DateTimeInput';
import { PickerPopover } from '../common/PickerPopover';

/** Size of a chart control group — the range chips (`rangeChipSize`) or this bar (`navSize`), each
 *  on its own. `sm` is the compact default; `md`/`lg` give a phone or a wall tablet something to
 *  hit (#871). */
export type ChartControlSize = 'sm' | 'md' | 'lg';
export const chartControlSize = (v: unknown): ChartControlSize => (v === 'md' || v === 'lg' ? v : 'sm');
const SIZE_CLS: Record<ChartControlSize, string> = {
    sm: 'px-1.5 py-0.5 text-[10px]',
    md: 'px-2 py-1 text-xs',
    lg: 'px-3 py-2 text-sm',
};
const ICON_SIZE: Record<ChartControlSize, number> = { sm: 12, md: 14, lg: 18 };
/** Gap between the controls, growing with them. */
export const chartControlGap = (size: ChartControlSize) => (size === 'lg' ? 'gap-1.5' : 'gap-1');
/** Where a control group sits (`rangeChipPosition`, `navPosition`): above the chart, or below it —
 *  out of the way of the header values and of the fullscreen overlay's close button. */
export const chartControlsBelow = (v: unknown) => v === 'bottom';

/** The controls of one edge of the chart: chips on the left, paging bar on the right. Where both
 *  do not fit, the bar wraps into a line of its own. Nothing to show = no row. */
export function ChartControlsRow({
    chips,
    bar,
    below,
}: {
    chips: React.ReactNode;
    bar: React.ReactNode;
    below: boolean;
}) {
    if (!chips && !bar) return null;
    return (
        <div
            className={`aura-chart-controls shrink-0 ${below ? 'mt-1' : 'mb-1'} flex flex-wrap items-center justify-between gap-x-2 gap-y-1 min-w-0`}
            data-edge={below ? 'bottom' : 'top'}
        >
            {chips || <span />}
            {bar && <div className="ml-auto max-w-full min-w-0">{bar}</div>}
        </div>
    );
}
/** Classes of one chart control: a range chip or a button of this bar. */
export const chartControlCls = (size: ChartControlSize) =>
    `nodrag ${SIZE_CLS[size]} rounded font-medium hover:opacity-80 transition-opacity disabled:opacity-40`;
const btnStyle = (active: boolean): React.CSSProperties => ({
    background: active ? 'var(--accent)' : 'var(--app-border)',
    color: active ? '#fff' : 'var(--text-secondary)',
});

/** The browsed window: one day as "Mo 27.10.", several as "21.10.–27.10.", hours with their time.
 *  The year only shows outside the current one — `withYear` forces it. */
export function navWindowLabel(w: NavWindow, span: NavSpan, locale: string, withYear = false): string {
    const first = new Date(w.start);
    const last = new Date(w.end - 1);
    if (!isDaySpan(span)) {
        const hm = (d: Date) => d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
        return `${first.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' })} ${hm(first)}–${hm(new Date(w.end))}`;
    }
    if (dayStart(first.getTime()) === dayStart(last.getTime())) {
        return first.toLocaleDateString(locale, { weekday: 'short', day: '2-digit', month: '2-digit' });
    }
    const year = new Date().getFullYear();
    const opts: Intl.DateTimeFormatOptions = {
        day: '2-digit',
        month: '2-digit',
        ...(withYear || first.getFullYear() !== year || last.getFullYear() !== year ? { year: '2-digit' } : {}),
    };
    return `${first.toLocaleDateString(locale, opts)}–${last.toLocaleDateString(locale, opts)}`;
}

/** The longest captions the date button can take for this span: every weekday, and the year that
 *  shows once the window leaves the current year. */
function widestLabels(span: NavSpan, locale: string): string[] {
    const today = dayStart(Date.now());
    return Array.from({ length: 7 }, (_, i) =>
        navWindowLabel(navWindow(span, shiftBy(today, i, 'd'), 'end'), span, locale, true),
    );
}

/** From–to fields of a free range (#931). Each field applies at once, so moving one end is one pick. */
function FreeRangePanel({
    nav,
    anchorRef,
    onClose,
}: {
    nav: ChartNav;
    anchorRef: React.RefObject<HTMLElement>;
    onClose: () => void;
}) {
    const t = useT();
    const w = nav.window;
    // Rolling: the fields start on today's window, the one ⇥ would show.
    const cur = w ?? (nav.span ? navWindow(nav.span, todayRef(nav.span, nav.anchor), nav.anchor) : null);
    const from = cur ? isoDay(cur.start) : '';
    const to = cur ? isoDay(cur.end - 1) : '';
    const max = Number.isFinite(nav.horizon) ? isoDay(nav.horizon) : undefined;
    const field = (label: string, value: string, onValue: (v: string) => void, testId: string) => (
        <label className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {label}
            <DateTimeInput
                kind="date"
                value={value}
                max={max}
                onValue={(v) => v && onValue(v)}
                className="nodrag rounded px-1.5 py-1 text-xs"
                style={{
                    background: 'var(--app-bg)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--app-border)',
                }}
                data-testid={testId}
            />
        </label>
    );
    return (
        <PickerPopover anchorRef={anchorRef} onClose={onClose}>
            <div className="flex flex-col gap-2 p-2.5" data-testid="echart-nav-range">
                {field(t('echart.navRangeFrom'), from, (v) => nav.pickRange(v, to || v), 'echart-nav-range-from')}
                {field(t('echart.navRangeTo'), to, (v) => nav.pickRange(from || v, v), 'echart-nav-range-to')}
            </div>
        </PickerPopover>
    );
}

export function ChartNavBar({
    nav,
    chips,
    size = 'sm',
}: {
    nav: ChartNav;
    chips: RangeChip[];
    size?: ChartControlSize;
}) {
    const t = useT();
    const btnCls = chartControlCls(size);
    const icon = ICON_SIZE[size];
    const gap = chartControlGap(size);
    const inputRef = useRef<HTMLInputElement>(null);
    const dateBtnRef = useRef<HTMLButtonElement>(null);
    const [rangeOpen, setRangeOpen] = useState(false);
    const closeRange = useCallback(() => setRangeOpen(false), []);
    const off = !nav.span;
    // What one arrow step is, for the tooltips: the active chip's caption ("7 Tage", "Quartal").
    const step =
        chips.find((c) => c.key === nav.chipKey)?.label ??
        (nav.span ? rangeLabel(nav.span.value, nav.span.unit, t) : '');
    const locale = t('echart.dateLocale');
    const label = nav.window && nav.span ? navWindowLabel(nav.window, nav.span, locale) : null;
    const ghosts = nav.span ? widestLabels(nav.span, locale) : [];
    const currentTitle = nav.onCurrent ? t('echart.navLiveTitle') : t('echart.dayTodayTitle');
    return (
        // The bar takes the width it needs at its widest — invisible copies with the longest
        // captions share its grid cell, the real bar sits on the right of it. Its row then wraps
        // (narrow widget) before the first ‹ and not because of it: a date appearing on ‹ would
        // otherwise push the bar onto the next line, away from under the pointer. Narrower than the
        // bar itself (big buttons, small widget), it wraps — ghosts and real bar alike, so the date
        // lands above the arrows instead of spilling out of the card (#871).
        <div
            className="aura-chart-nav grid justify-items-end max-w-full pointer-events-none"
            data-testid="echart-nav"
            title={off ? t('echart.navTotalHint') : undefined}
        >
            {ghosts.map((g, i) => (
                <div
                    key={i}
                    className={`invisible flex flex-wrap justify-end items-center ${gap}`}
                    style={{ gridArea: '1 / 1' }}
                    aria-hidden
                >
                    <span className={`${btnCls} flex items-center gap-1 whitespace-nowrap tabular-nums mr-1`}>
                        <CalendarDays size={icon} />
                        {g}
                    </span>
                    {[0, 1, 2].map((k) => (
                        <span key={k} className={`${btnCls} inline-flex`}>
                            <ChevronLeft size={icon} />
                        </span>
                    ))}
                </div>
            ))}
            <div
                className={`flex flex-wrap justify-end items-center ${gap} pointer-events-auto`}
                style={{ gridArea: '1 / 1' }}
            >
                {/* The date comes first: the bar sits on the right, so a caption that changes its
                    width (none while rolling, then "Mi 29.10.", then "Di 28.10.") grows to the left
                    and the arrows stay under the pointer. It is the picker's trigger — a field of
                    its own would not fit the header on a narrow widget. The input has to stay
                    rendered for showPicker(), so it is collapsed rather than hidden. */}
                <span className="relative inline-flex items-center mr-1">
                    <input
                        ref={inputRef}
                        type="date"
                        className="nodrag absolute bottom-0 left-0 w-0 h-0 p-0 border-0 opacity-0 pointer-events-none"
                        tabIndex={-1}
                        aria-hidden
                        value={nav.window && nav.ref !== null ? isoDay(dayOfRef(nav.ref, nav.anchor)) : ''}
                        max={Number.isFinite(nav.horizon) ? isoDay(nav.horizon) : undefined}
                        onChange={(e) => nav.pickDay(e.target.value)}
                    />
                    <button
                        ref={dateBtnRef}
                        className={`${btnCls} flex items-center gap-1 whitespace-nowrap tabular-nums`}
                        style={btnStyle(false)}
                        title={nav.freeRange ? t('echart.navRangePickTitle') : t('echart.dayPickTitle')}
                        aria-expanded={nav.freeRange ? rangeOpen : undefined}
                        disabled={off}
                        data-testid="echart-nav-date"
                        onClick={() => (nav.freeRange ? setRangeOpen((v) => !v) : openNativePicker(inputRef.current))}
                    >
                        <CalendarDays size={icon} />
                        {label}
                    </button>
                    {rangeOpen && nav.freeRange && !off && (
                        <FreeRangePanel nav={nav} anchorRef={dateBtnRef} onClose={closeRange} />
                    )}
                </span>
                <button
                    className={btnCls}
                    style={btnStyle(false)}
                    title={t('echart.dayPrevTitle', { step })}
                    aria-label={t('echart.dayPrevTitle', { step })}
                    disabled={off}
                    data-testid="echart-nav-prev"
                    onClick={() => nav.command('prev')}
                >
                    <ChevronLeft size={icon} />
                </button>
                <button
                    className={btnCls}
                    style={btnStyle(false)}
                    title={t('echart.dayNextTitle', { step })}
                    aria-label={t('echart.dayNextTitle', { step })}
                    disabled={!nav.canNext}
                    data-testid="echart-nav-next"
                    onClick={() => nav.command('next')}
                >
                    <ChevronRight size={icon} />
                </button>
                {/* ⇥ rather than "Heute": the arrows step by the chip, so a day word would read as
                yesterday/tomorrow on a week or a month. */}
                <button
                    className={btnCls}
                    style={btnStyle(nav.onCurrent)}
                    title={currentTitle}
                    aria-label={currentTitle}
                    aria-pressed={nav.onCurrent}
                    disabled={off}
                    data-testid="echart-nav-today"
                    onClick={() => nav.command(nav.onCurrent ? 'now' : 'today')}
                >
                    <ArrowRightToLine size={icon} />
                </button>
            </div>
        </div>
    );
}
