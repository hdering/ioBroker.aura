import { useT, type TranslationKey } from '../../../i18n';
import type { EChartSeriesConfig } from '../../../hooks/useMultiSeriesData';
import { WEATHER_FIELDS, weatherField } from '../../../utils/weatherForecast';
import { inputCls, inputStyle } from './chartShared';

/**
 * A weather series (#1089): what Open-Meteo forecasts for the place — the value, whether the
 * past shows the current model or what was forecast the day before, and the place itself
 * (empty = ioBroker's system settings, like the timer's sunrise).
 */
export function ChartSeriesWeatherPanel({
    s,
    update,
}: {
    s: EChartSeriesConfig;
    update: (patch: Partial<EChartSeriesConfig>) => void;
}) {
    const t = useT();
    const field = weatherField(s.weatherField) ?? WEATHER_FIELDS[0];
    const label = (k: string) => (
        <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
            {t(k as TranslationKey)}
        </label>
    );
    const num = (v: string) => (v.trim() === '' ? undefined : Number(v.replace(',', '.')));
    return (
        <div className="flex flex-col gap-2" data-aura-weather-panel>
            <div>
                {label('echart.weatherField')}
                <select
                    value={field.id}
                    onChange={(e) => update({ weatherField: e.target.value })}
                    className={`${inputCls} w-full`}
                    style={inputStyle}
                    data-aura-weather-field
                >
                    <optgroup label={t('echart.weatherHourly')}>
                        {WEATHER_FIELDS.filter((f) => !f.daily).map((f) => (
                            <option key={f.id} value={f.id}>
                                {t(`echart.weather.${f.id}` as TranslationKey)} ({f.unit})
                            </option>
                        ))}
                    </optgroup>
                    <optgroup label={t('echart.weatherDaily')}>
                        {WEATHER_FIELDS.filter((f) => f.daily).map((f) => (
                            <option key={f.id} value={f.id}>
                                {t(`echart.weather.${f.id}` as TranslationKey)} ({f.unit})
                            </option>
                        ))}
                    </optgroup>
                </select>
            </div>
            <div>
                {label('echart.weatherRun')}
                <select
                    value={s.weatherRun ?? 'current'}
                    onChange={(e) =>
                        update({
                            weatherRun:
                                e.target.value === 'previous' || e.target.value === 'analysis'
                                    ? e.target.value
                                    : undefined,
                        })
                    }
                    className={`${inputCls} w-full`}
                    style={inputStyle}
                    title={t('echart.weatherRunHint')}
                >
                    <option value="current">{t('echart.weatherRunCurrent')}</option>
                    <option value="previous" disabled={!field.previous && !field.fromHourly}>
                        {t('echart.weatherRunPrevious')}
                    </option>
                    <option value="analysis">{t('echart.weatherRunAnalysis')}</option>
                </select>
            </div>
            <div>
                {label('echart.weatherPlace')}
                <div className="flex gap-1">
                    <input
                        type="text"
                        inputMode="decimal"
                        value={s.weatherLatitude ?? ''}
                        onChange={(e) => update({ weatherLatitude: num(e.target.value) })}
                        placeholder={t('echart.weatherLat')}
                        className={`${inputCls} flex-1 min-w-0`}
                        style={inputStyle}
                    />
                    <input
                        type="text"
                        inputMode="decimal"
                        value={s.weatherLongitude ?? ''}
                        onChange={(e) => update({ weatherLongitude: num(e.target.value) })}
                        placeholder={t('echart.weatherLon')}
                        className={`${inputCls} flex-1 min-w-0`}
                        style={inputStyle}
                    />
                </div>
                <p className="text-[10px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                    {t('echart.weatherPlaceHint')}
                </p>
            </div>
        </div>
    );
}
