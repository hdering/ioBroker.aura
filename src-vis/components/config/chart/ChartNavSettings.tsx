/**
 * Paging settings of the chart widgets (issue #871): paging on/off, start on the current window,
 * what the picked date is, size and position of the controls, the link group and the navigation
 * datapoints. One editor for the
 * advanced, the simple and the distribution chart — each passes its own option keys.
 */
import { useT } from '../../../i18n';
import { StatusDpField } from '../StatusDpField';
import { Unavailable } from '../Unavailable';
import { inputCls, inputStyle } from './chartShared';

export interface ChartNavKeys {
    paging: string;
    startOnCurrent: string;
    anchor: string;
    group: string;
    groupMode: string;
    dateDp: string;
    /** End of a free range (#931) — turns `dateDp` into the start. */
    endDp: string;
    /** The date button picks from–to (#931). */
    freeRange: string;
    /** Minutes of idle after which the chart returns to its configured range (#932). */
    idleReset: string;
    rangeDp: string;
    commandDp: string;
    /** Forecast keys — only the advanced chart has them. */
    future?: string;
    current?: string;
    lead?: string;
}

/** Option keys of the simple and the distribution chart. */
export const PLAIN_NAV_KEYS: ChartNavKeys = {
    paging: 'dayNav',
    startOnCurrent: 'dayNavDefault',
    anchor: 'navAnchor',
    group: 'navGroup',
    groupMode: 'navGroupMode',
    dateDp: 'navDateDp',
    endDp: 'navEndDp',
    freeRange: 'navFreeRange',
    idleReset: 'navIdleReset',
    rangeDp: 'navRangeDp',
    commandDp: 'navCommandDp',
};

/** Option keys of the advanced chart. */
export const ECHART_NAV_KEYS: ChartNavKeys = {
    paging: 'echartDayNav',
    startOnCurrent: 'echartDayNavDefault',
    anchor: 'echartNavAnchor',
    group: 'echartNavGroup',
    groupMode: 'echartNavGroupMode',
    dateDp: 'echartNavDateDp',
    endDp: 'echartNavEndDp',
    freeRange: 'echartNavFreeRange',
    idleReset: 'echartNavIdleReset',
    rangeDp: 'echartNavRangeDp',
    commandDp: 'echartNavCommandDp',
    future: 'echartNavFuture',
    current: 'echartNavCurrent',
    lead: 'echartRangeLead',
};

/** Small explanation under a setting. */
function Hint({ children, className = '' }: { children: string; className?: string }) {
    return (
        <p
            className={`text-[10px] mt-1 leading-tight ${className}`}
            style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
        >
            {children}
        </p>
    );
}

/** Size and position of one control group: the range chips or the paging bar. */
function ControlLook({
    o,
    set,
    sizeKey,
    posKey,
    testId,
    label,
    className = '',
}: {
    o: Record<string, unknown>;
    set: (patch: Record<string, unknown>) => void;
    sizeKey: string;
    posKey: string;
    testId: string;
    label: string;
    className?: string;
}) {
    const t = useT();
    const size = o[sizeKey] === 'md' || o[sizeKey] === 'lg' ? (o[sizeKey] as string) : 'sm';
    return (
        <div className={`flex items-center gap-2 mt-2 ${className}`} data-testid={testId}>
            <span className="text-[11px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                {label}
            </span>
            <select
                value={size}
                onChange={(e) => set({ [sizeKey]: e.target.value === 'sm' ? undefined : e.target.value })}
                className={`${inputCls} flex-1 min-w-0`}
                style={inputStyle}
                aria-label={t('echart.controlSize')}
                title={t('echart.controlSize')}
                data-testid={`${testId}-size`}
            >
                <option value="sm">{t('echart.controlSizeSm')}</option>
                <option value="md">{t('echart.controlSizeMd')}</option>
                <option value="lg">{t('echart.controlSizeLg')}</option>
            </select>
            <select
                value={o[posKey] === 'bottom' ? 'bottom' : 'top'}
                onChange={(e) => set({ [posKey]: e.target.value === 'bottom' ? 'bottom' : undefined })}
                className={`${inputCls} flex-1 min-w-0`}
                style={inputStyle}
                aria-label={t('echart.controlPosition')}
                title={t('echart.controlPosition')}
                data-testid={`${testId}-position`}
            >
                <option value="top">{t('echart.controlPositionTop')}</option>
                <option value="bottom">{t('echart.controlPositionBottom')}</option>
            </select>
        </div>
    );
}

export function ChartNavSettings({
    o,
    set,
    keys,
    forecastUnavailable,
}: {
    o: Record<string, unknown>;
    set: (patch: Record<string, unknown>) => void;
    keys: ChartNavKeys;
    /** Why the forecast settings do not apply (another chart mode), undefined when they do. */
    forecastUnavailable?: string;
}) {
    const t = useT();
    const paging = o[keys.paging] === true;
    const needsPaging = paging ? undefined : t('echart.navNeedsPaging');
    const str = (k: string) => (o[k] as string | undefined) ?? undefined;
    const future = keys.future ? (str(keys.future) ?? '').trim() : '';
    const futureKind = future === '' || future === 'none' ? 'none' : future === 'data' ? 'data' : 'fixed';
    return (
        <div data-testid="chart-nav-settings">
            {/* Size and position of the range chips — the paging bar has its own below (#871). */}
            <Unavailable reason={o.lockRange === true ? t('echart.rangeChipsLocked') : undefined}>
                <ControlLook
                    o={o}
                    set={set}
                    sizeKey="rangeChipSize"
                    posKey="rangeChipPosition"
                    testId="chart-chip-look"
                    label={t('echart.rangeChipsLook')}
                />
            </Unavailable>
            <label className="flex items-center gap-2 mt-2 cursor-pointer select-none">
                <input
                    type="checkbox"
                    checked={paging}
                    onChange={(e) => set({ [keys.paging]: e.target.checked })}
                    className="rounded"
                />
                <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {t('echart.dayNavToggle')}
                </span>
            </label>
            <Unavailable reason={needsPaging}>
                <label className="flex items-center gap-2 mt-2 ml-5 cursor-pointer select-none">
                    <input
                        type="checkbox"
                        checked={o[keys.startOnCurrent] === true}
                        onChange={(e) => set({ [keys.startOnCurrent]: e.target.checked })}
                        className="rounded"
                    />
                    <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {t('echart.dayNavDefaultToggle')}
                    </span>
                </label>
                <Unavailable reason={o.lockRange === true ? t('echart.rangeChipsLocked') : undefined}>
                    <label className="flex items-center gap-2 mt-2 ml-5 cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={o[keys.freeRange] === true}
                            onChange={(e) => set({ [keys.freeRange]: e.target.checked || undefined })}
                            className="rounded"
                            data-testid="chart-nav-free-range"
                        />
                        <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('echart.navFreeRange')}
                        </span>
                    </label>
                    <Hint className="ml-5">{t('echart.navFreeRangeHint')}</Hint>
                </Unavailable>
                <div className="flex items-center gap-2 mt-2 ml-5">
                    <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {t('echart.navAnchor')}
                    </span>
                    <select
                        value={o[keys.anchor] === 'start' ? 'start' : 'end'}
                        onChange={(e) => set({ [keys.anchor]: e.target.value === 'start' ? 'start' : undefined })}
                        className={`${inputCls} flex-1 min-w-0`}
                        style={inputStyle}
                    >
                        <option value="end">{t('echart.navAnchorEnd')}</option>
                        <option value="start">{t('echart.navAnchorStart')}</option>
                    </select>
                </div>
                <Hint className="ml-5">
                    {o[keys.anchor] === 'start' ? t('echart.navAnchorStartHint') : t('echart.navAnchorEndHint')}
                </Hint>
                <ControlLook
                    o={o}
                    set={set}
                    sizeKey="navSize"
                    posKey="navPosition"
                    testId="chart-nav-look"
                    label={t('echart.navLook')}
                    className="ml-5"
                />
            </Unavailable>
            <div className="flex items-center gap-2 mt-2" data-testid="chart-nav-idle-reset">
                <span className="text-[11px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                    {t('echart.navIdleReset')}
                </span>
                <input
                    type="number"
                    min={0}
                    step={1}
                    value={Number(o[keys.idleReset]) > 0 ? String(o[keys.idleReset]) : ''}
                    onChange={(e) => {
                        const n = Math.round(Number(e.target.value));
                        set({ [keys.idleReset]: n > 0 ? n : undefined });
                    }}
                    placeholder={t('echart.navIdleResetOff')}
                    className={`${inputCls} w-20`}
                    style={inputStyle}
                />
                <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    min
                </span>
            </div>
            <Hint>{t('echart.navIdleResetHint')}</Hint>
            {keys.future && keys.current && keys.lead && (
                <Unavailable reason={forecastUnavailable}>
                    <p className="text-[11px] mt-3 mb-1 font-medium" style={{ color: 'var(--text-secondary)' }}>
                        {t('echart.forecastTitle')}
                    </p>
                    <Hint>{t('echart.forecastHint')}</Hint>
                    <div className="flex items-center gap-2 mt-1">
                        <span className="text-[11px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                            {t('echart.rangeLead')}
                        </span>
                        <input
                            type="text"
                            value={str(keys.lead) ?? ''}
                            onChange={(e) => set({ [keys.lead as string]: e.target.value.trim() || undefined })}
                            placeholder="36h"
                            className={`${inputCls} w-20`}
                            style={inputStyle}
                            data-testid="chart-nav-lead"
                        />
                    </div>
                    <Hint>{t('echart.rangeLeadHint')}</Hint>
                    <Unavailable reason={needsPaging}>
                        <div className="flex items-center gap-2 mt-2">
                            <span className="text-[11px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                                {t('echart.navFuture')}
                            </span>
                            <select
                                value={futureKind}
                                onChange={(e) =>
                                    set({
                                        [keys.future as string]:
                                            e.target.value === 'none'
                                                ? undefined
                                                : e.target.value === 'data'
                                                  ? 'data'
                                                  : '7d',
                                    })
                                }
                                className={`${inputCls} flex-1 min-w-0`}
                                style={inputStyle}
                                data-testid="chart-nav-future"
                            >
                                <option value="none">{t('echart.navFutureNone')}</option>
                                <option value="data">{t('echart.navFutureData')}</option>
                                <option value="fixed">{t('echart.navFutureFixed')}</option>
                            </select>
                            {futureKind === 'fixed' && (
                                <input
                                    type="text"
                                    value={future}
                                    onChange={(e) =>
                                        set({ [keys.future as string]: e.target.value.trim() || undefined })
                                    }
                                    placeholder="16d"
                                    className={`${inputCls} w-16`}
                                    style={inputStyle}
                                />
                            )}
                        </div>
                        <Hint>
                            {futureKind === 'data'
                                ? t('echart.navFutureDataHint')
                                : futureKind === 'fixed'
                                  ? t('echart.navFutureFixedHint')
                                  : t('echart.navFutureNoneHint')}
                        </Hint>
                        <div className="flex items-center gap-2 mt-2">
                            <span className="text-[11px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                                {t('echart.navCurrent')}
                            </span>
                            <select
                                value={o[keys.current] === 'starts-today' ? 'starts-today' : 'contains-now'}
                                onChange={(e) =>
                                    set({
                                        [keys.current as string]:
                                            e.target.value === 'starts-today' ? 'starts-today' : undefined,
                                    })
                                }
                                className={`${inputCls} flex-1 min-w-0`}
                                style={inputStyle}
                            >
                                <option value="contains-now">{t('echart.navCurrentNow')}</option>
                                <option value="starts-today">{t('echart.navCurrentToday')}</option>
                            </select>
                        </div>
                        <Hint>
                            {o[keys.current] === 'starts-today'
                                ? t('echart.navCurrentTodayHint')
                                : t('echart.navCurrentNowHint')}
                        </Hint>
                    </Unavailable>
                </Unavailable>
            )}
            <div className="mt-3">
                <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                    {t('echart.navGroup')}
                </label>
                <input
                    type="text"
                    value={str(keys.group) ?? ''}
                    onChange={(e) => set({ [keys.group]: e.target.value || undefined })}
                    placeholder={t('cfg.cellEditor.eg', { example: 'energie' })}
                    className={`${inputCls} w-full`}
                    style={inputStyle}
                />
                <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                    {t('echart.navGroupHint')}
                </p>
                <Unavailable reason={(str(keys.group) ?? '').trim() ? undefined : t('echart.navGroupModeNeedsGroup')}>
                    <div className="flex items-center gap-2 mt-2">
                        <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('echart.navGroupMode')}
                        </span>
                        <select
                            value={o[keys.groupMode] === 'date' ? 'date' : 'all'}
                            onChange={(e) => set({ [keys.groupMode]: e.target.value === 'date' ? 'date' : undefined })}
                            className={`${inputCls} flex-1 min-w-0`}
                            style={inputStyle}
                            data-testid="chart-nav-group-mode"
                        >
                            <option value="all">{t('echart.navGroupModeAll')}</option>
                            <option value="date">{t('echart.navGroupModeDate')}</option>
                        </select>
                    </div>
                    <Hint>
                        {o[keys.groupMode] === 'date'
                            ? t('echart.navGroupModeDateHint')
                            : t('echart.navGroupModeAllHint')}
                    </Hint>
                </Unavailable>
            </div>
            <p className="text-[11px] mt-3 mb-1 font-medium" style={{ color: 'var(--text-secondary)' }}>
                {t('echart.navDpsTitle')}
            </p>
            <div className="flex flex-col gap-2">
                <StatusDpField
                    label={t('echart.navRangeDp')}
                    hint={t('echart.navRangeDpHint')}
                    placeholder="0_userdata.0.chart.range"
                    value={str(keys.rangeDp)}
                    onChange={(id) => set({ [keys.rangeDp]: id })}
                />
                <Unavailable reason={needsPaging} className="flex flex-col gap-2">
                    <StatusDpField
                        label={t('echart.navDateDp')}
                        hint={t('echart.navDateDpHint')}
                        placeholder="0_userdata.0.chart.date"
                        value={str(keys.dateDp)}
                        onChange={(id) => set({ [keys.dateDp]: id })}
                    />
                    <StatusDpField
                        label={t('echart.navEndDp')}
                        hint={t('echart.navEndDpHint')}
                        placeholder="0_userdata.0.chart.dateEnd"
                        value={str(keys.endDp)}
                        onChange={(id) => set({ [keys.endDp]: id })}
                    />
                    <StatusDpField
                        label={t('echart.navCommandDp')}
                        hint={t('echart.navCommandDpHint')}
                        placeholder="0_userdata.0.chart.command"
                        value={str(keys.commandDp)}
                        onChange={(id) => set({ [keys.commandDp]: id })}
                    />
                </Unavailable>
            </div>
        </div>
    );
}
