/**
 * Editor of the custom grid's 'widget' cell (#838, #1098). Two sources:
 *   - "Diagramm-Widget": an existing chart widget of the dashboard — on a tab or in a
 *     popup view — shown here; its settings stay on that widget.
 *   - "Eigener Verlauf": the history of the widget's main datapoint (or another one),
 *     with a handful of settings kept on the cell. "Erweitert" turns it into a real
 *     chart widget beside this one, which the cell then mirrors — the full chart
 *     editor is one click away instead of a popup inside this dialog.
 */
import { useMemo } from 'react';
import { Database, Settings2 } from 'lucide-react';
import type { CustomCell, WidgetConfig } from '../../types';
import { useDashboardStore } from '../../store/dashboardStore';
import { BUILTIN_VIEW_IDS, usePopupConfigStore } from '../../store/popupConfigStore';
import {
    OWN_CHART_RANGES,
    chartSourceOf,
    chartWidgetFromCell,
    mirrorableCharts,
    ownChartSettings,
} from '../../utils/embedCell';
import { chartRangeLabel } from '../../hooks/useChartHistory';
import { ColorPicker } from '../common/ColorPicker';
import { Unavailable } from '../config/Unavailable';
import { useT } from '../../i18n';

const inputCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
const inputSty: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};
const hint: React.CSSProperties = { color: 'var(--text-secondary)' };

export function WidgetCellEditor({
    cell,
    hostId,
    host,
    onChange,
    onOpenDpPicker,
}: {
    cell: CustomCell;
    /** The widget that owns the grid — it must not mirror itself. */
    hostId: string;
    /** The widget that owns the grid: its main datapoint is the own chart's default. */
    host?: Pick<WidgetConfig, 'datapoint' | 'title' | 'options'>;
    onChange: (patch: Partial<CustomCell>) => void;
    onOpenDpPicker?: () => void;
}) {
    const t = useT();
    const layouts = useDashboardStore((s) => s.layouts);
    const addWidgetBeside = useDashboardStore((s) => s.addWidgetBeside);
    const views = usePopupConfigStore((s) => s.views);
    const charts = useMemo(() => {
        const out: { w: WidgetConfig; where: string }[] = [];
        for (const l of layouts)
            for (const sec of l.sections)
                for (const tab of sec.tabs)
                    for (const w of mirrorableCharts(tab.widgets, hostId))
                        out.push({ w, where: layouts.length > 1 ? `${l.name} › ${tab.name}` : tab.name });
        // The built-in views are templates for any datapoint — nothing to mirror.
        for (const v of views.filter((x) => !BUILTIN_VIEW_IDS.has(x.id)))
            for (const w of mirrorableCharts(v.widgets, hostId)) out.push({ w, where: `Popup › ${v.name}` });
        return out;
    }, [layouts, views, hostId]);
    // "Erweitert" places the chart widget beside the host — only a host on a tab has a place.
    const hostOnTab = useMemo(
        () =>
            layouts.some((l) =>
                l.sections.some((sec) => sec.tabs.some((tab) => tab.widgets.some((w) => w.id === hostId))),
            ),
        [layouts, hostId],
    );

    const source = chartSourceOf(cell);
    const s = ownChartSettings(cell);
    const mainDp = host?.datapoint ?? '';

    const toAdvanced = () => {
        if (!host) return;
        const id = `w-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        if (addWidgetBeside(hostId, chartWidgetFromCell(cell, host, id)))
            onChange({ chartSource: undefined, embedWidgetId: id });
    };

    const check = (key: 'chartYAxis' | 'chartXAxis' | 'chartGrid', label: string) => (
        <label className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-primary)' }}>
            <input
                type="checkbox"
                data-aura-cell-chart-opt={key}
                checked={cell[key] === true}
                onChange={(e) => onChange({ [key]: e.target.checked || undefined })}
            />
            {label}
        </label>
    );

    return (
        <div className="aura-widget-cell-editor space-y-2">
            <div className="flex gap-1">
                {(['widget', 'own'] as const).map((src) => (
                    <button
                        key={src}
                        type="button"
                        data-aura-cell-chart-source={src}
                        onClick={() => onChange({ chartSource: src === 'own' ? 'own' : undefined })}
                        className="flex-1 text-xs rounded-lg px-2 py-1.5"
                        style={{
                            ...inputSty,
                            ...(source === src
                                ? { borderColor: 'var(--accent)', color: 'var(--accent)', fontWeight: 600 }
                                : {}),
                        }}
                    >
                        {t(src === 'own' ? 'cfg.cellEditor.chartOwn' : 'cfg.cellEditor.chartWidget')}
                    </button>
                ))}
            </div>

            {source === 'widget' ? (
                <div>
                    <select
                        value={cell.embedWidgetId ?? ''}
                        onChange={(e) => onChange({ embedWidgetId: e.target.value || undefined })}
                        className={inputCls}
                        style={inputSty}
                    >
                        <option value="">{t('cfg.cellEditor.choose')}</option>
                        {charts.map(({ w, where }) => (
                            <option key={w.id} value={w.id}>
                                {`${w.title || t(`widget.${w.type as 'chart' | 'echart' | 'echartsPreset'}`)} — ${where}`}
                            </option>
                        ))}
                    </select>
                    <p className="text-[10px] mt-1" style={hint}>
                        {charts.length === 0 ? t('cfg.cellEditor.noChart') : t('cfg.cellEditor.chartHint')}
                    </p>
                </div>
            ) : (
                <>
                    <div>
                        <label className="text-[11px] mb-1 block" style={hint}>
                            {t('cfg.cellEditor.chartDp')}
                        </label>
                        <div className="flex gap-1">
                            <input
                                type="text"
                                data-aura-cell-chart-dp
                                value={cell.chartDp ?? ''}
                                placeholder={mainDp || t('cfg.cellEditor.chartDpNone')}
                                onChange={(e) => onChange({ chartDp: e.target.value || undefined })}
                                className="flex-1 min-w-0 text-xs rounded-lg px-2 py-1.5 focus:outline-none font-mono"
                                style={inputSty}
                            />
                            {onOpenDpPicker && (
                                <button
                                    type="button"
                                    onClick={onOpenDpPicker}
                                    className="text-xs px-2 py-1.5 rounded-lg shrink-0"
                                    style={{ background: 'var(--accent)', color: '#fff', border: 'none' }}
                                    title={t('cfg.cellEditor.pickDp')}
                                >
                                    <Database size={12} />
                                </button>
                            )}
                        </div>
                        <p className="text-[10px] mt-1" style={hint}>
                            {t('cfg.cellEditor.chartDpHint')}
                        </p>
                    </div>
                    <div className="flex gap-2">
                        <div className="flex-1">
                            <label className="text-[11px] mb-1 block" style={hint}>
                                {t('cfg.cellEditor.chartRange')}
                            </label>
                            <select
                                data-aura-cell-chart-range
                                value={s.range}
                                onChange={(e) =>
                                    onChange({ chartRange: e.target.value as NonNullable<CustomCell['chartRange']> })
                                }
                                className={inputCls}
                                style={inputSty}
                            >
                                {OWN_CHART_RANGES.map((r) => (
                                    <option key={r} value={r}>
                                        {chartRangeLabel(r, t)}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="flex-1">
                            <label className="text-[11px] mb-1 block" style={hint}>
                                {t('cfg.cellEditor.chartStyle')}
                            </label>
                            <select
                                data-aura-cell-chart-style
                                value={s.style}
                                onChange={(e) => onChange({ chartStyle: e.target.value as 'line' | 'area' })}
                                className={inputCls}
                                style={inputSty}
                            >
                                <option value="area">{t('cfg.cellEditor.chartStyle.area')}</option>
                                <option value="line">{t('cfg.cellEditor.chartStyle.line')}</option>
                            </select>
                        </div>
                        <div style={{ width: 56 }}>
                            <label className="text-[11px] mb-1 block" style={hint}>
                                {t('cfg.cellEditor.chartColor')}
                            </label>
                            <ColorPicker
                                value={cell.chartColor || 'var(--accent)'}
                                onChange={(v) => onChange({ chartColor: v })}
                                className="w-full h-8 rounded cursor-pointer border-0 p-0"
                            />
                        </div>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                        {check('chartYAxis', t('cfg.cellEditor.chartYAxis'))}
                        {check('chartXAxis', t('cfg.cellEditor.chartXAxis'))}
                        {check('chartGrid', t('cfg.cellEditor.chartGrid'))}
                    </div>
                    <Unavailable reason={!hostOnTab ? t('cfg.cellEditor.chartAdvancedNoTab') : undefined}>
                        <button
                            type="button"
                            data-aura-cell-chart-advanced
                            disabled={!hostOnTab || !host}
                            onClick={toAdvanced}
                            className="w-full flex items-center justify-center gap-1.5 text-xs rounded-lg px-2 py-1.5 disabled:opacity-50"
                            style={inputSty}
                        >
                            <Settings2 size={12} />
                            {t('cfg.cellEditor.chartAdvanced')}
                        </button>
                        <p className="text-[10px] mt-1" style={hint}>
                            {t('cfg.cellEditor.chartAdvancedHint')}
                        </p>
                    </Unavailable>
                </>
            )}
        </div>
    );
}
