/**
 * EnumConfig — config panel for the "Auswahlfeld" (enum) widget.
 *
 * Maps DP values (e.g. 0/1/2/3) to entries and offers a one-click import from
 * the DP's native common.states. Each entry is edited in a single compact row:
 * value/id · icon · label · color · up/down · remove — mirroring the universal
 * widget's DP-Auswahlfeld cell. How the current selection is rendered
 * (text / icon+text / icon) is a widget-level option (see Darstellung).
 *
 * Alternatively the whole list can come from a datapoint holding JSON
 * (issue #577) — then the entries are read live instead of being maintained
 * here, and this panel only configures the source and its field names via
 * the shared EnumJsonSourceSection (the Universal Widget's Auswahl cell
 * offers the very same editor).
 */
import { useState, type ReactNode } from 'react';
import type { WidgetConfig } from '../../types';
import { type EnumEntry } from '../widgets/enumEntry';
import { readCommonStates } from '../../utils/commonStates';
import type { EnumJsonKeys } from '../../utils/enumEntriesJson';
import { EnumEntriesEditor } from './EnumEntriesEditor';
import { EnumJsonSourceSection } from './EnumJsonSourceSection';
import { ConfigSection, SubGroup } from './ConfigSection';
import { CircleMenuSettings, showsCircleMenu } from './CircleMenuSettings';
import { StatusDpField } from './StatusDpField';
import { useT } from '../../i18n';

interface Props {
    config: WidgetConfig;
    onConfigChange: (config: WidgetConfig) => void;
    /** The shared main datapoint field (WidgetFrame renderMainDpField). */
    mainDpField: ReactNode;
}

/** Small on/off switch matching the config-panel style. */
function Toggle({ on, onClick }: { on: boolean; onClick: () => void }) {
    return (
        <button
            onClick={onClick}
            className="relative w-7 h-4 rounded-full transition-colors shrink-0"
            style={{ background: on ? 'var(--accent)' : 'var(--app-border)' }}
        >
            <span
                className="absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform"
                style={{ left: on ? '14px' : '2px' }}
            />
        </button>
    );
}

const iSty: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};
const fieldCls = 'text-xs rounded-lg px-2 py-1.5 focus:outline-none';

/** Widget option name carrying the field-name override for one JSON field. */
const KEY_OPTION: Record<keyof EnumJsonKeys, string> = {
    value: 'entriesValueKey',
    label: 'entriesLabelKey',
    color: 'entriesColorKey',
    icon: 'entriesIconKey',
    image: 'entriesImageKey',
};

export function EnumConfig({ config, onConfigChange, mainDpField }: Props) {
    const t = useT();
    const o = config.options ?? {};
    const setO = (patch: Record<string, unknown>) => onConfigChange({ ...config, options: { ...o, ...patch } });
    const entries = (o.entries as EnumEntry[] | undefined) ?? [];
    const [importStatus, setImportStatus] = useState<string | null>(null);
    const [importing, setImporting] = useState(false);
    const fromJson = o.entriesSource === 'json';
    const isCircle = config.layout === 'circle';

    const importFromStates = async () => {
        if (!config.datapoint) {
            setImportStatus(t('cfg.enum.noDp'));
            return;
        }
        setImporting(true);
        setImportStatus(null);
        try {
            const parsed = await readCommonStates(config.datapoint);
            if (!parsed) {
                setImportStatus(t('cfg.enum.noStates'));
                return;
            }
            const imported: EnumEntry[] = Object.entries(parsed).map(([k, v]) => ({
                value: String(k),
                label: String(v),
            }));
            setO({ entries: imported });
            setImportStatus(t('cfg.enum.imported', { n: imported.length }));
        } catch (err) {
            setImportStatus(t('cfg.enum.readError'));

            console.error('[EnumConfig] import failed', err);
        } finally {
            setImporting(false);
        }
    };

    return (
        <>
            <ConfigSection title={t('cfg.section.datapoints')} sectionKey="datapoints">
                {mainDpField}
                <StatusDpField value={o.statusDp as string | undefined} onChange={(id) => setO({ statusDp: id })} />
            </ConfigSection>
            <ConfigSection title={t('cfg.section.settings')} sectionKey="settings">
                <SubGroup title={t('cfg.enum.entries')}>
                    {/* Quelle der Einträge: von Hand gepflegt oder aus einem JSON-DP (#577) */}
                    <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.enum.entries')}
                        </label>
                        <div
                            className="flex rounded-lg overflow-hidden shrink-0"
                            style={{ border: '1px solid var(--app-border)' }}
                        >
                            {(
                                [
                                    { key: 'manual', label: t('cfg.enum.manual') },
                                    { key: 'json', label: t('cfg.enum.jsonDp') },
                                ] as const
                            ).map(({ key, label }) => {
                                const active = (fromJson ? 'json' : 'manual') === key;
                                return (
                                    <button
                                        key={key}
                                        onClick={() => setO({ entriesSource: key })}
                                        className="text-[10px] px-2 py-1 transition-colors"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: 'none',
                                        }}
                                    >
                                        {label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {fromJson && (
                        <EnumJsonSourceSection
                            dp={(o.entriesDp as string) ?? ''}
                            keys={{
                                value: o.entriesValueKey as string | undefined,
                                label: o.entriesLabelKey as string | undefined,
                                color: o.entriesColorKey as string | undefined,
                                icon: o.entriesIconKey as string | undefined,
                                image: o.entriesImageKey as string | undefined,
                            }}
                            onDpChange={(dp) => setO({ entriesDp: dp })}
                            onKeyChange={(field, v) => setO({ [KEY_OPTION[field]]: v })}
                        />
                    )}

                    {!fromJson && (
                        <>
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={importFromStates}
                                    disabled={importing || !config.datapoint}
                                    className="text-[11px] px-2 py-1 rounded-lg hover:opacity-80 disabled:opacity-40"
                                    style={{
                                        background: 'var(--app-bg)',
                                        color: 'var(--text-secondary)',
                                        border: '1px solid var(--app-border)',
                                    }}
                                >
                                    {importing ? t('cfg.enum.reading') : t('cfg.enum.importStates')}
                                </button>
                                {importStatus && (
                                    <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                                        {importStatus}
                                    </span>
                                )}
                            </div>

                            <EnumEntriesEditor
                                entries={entries}
                                onChange={(next) => setO({ entries: next })}
                                emptyHint={t('cfg.enum.emptyHint')}
                            />
                        </>
                    )}
                </SubGroup>
            </ConfigSection>
            <ConfigSection title={t('cfg.section.look')} sectionKey="look">
                {showsCircleMenu(config.layout, o) && (
                    <CircleMenuSettings
                        o={o}
                        setO={setO}
                        intro={t('cfg.enum.circleIntro')}
                        iconPlaceholder={t('cfg.enum.circleIconPlaceholder')}
                        widgetIconFallback={false}
                    />
                )}
                {/* ── Anzeige (die Schalter stehen in „Sichtbare Felder“) ── */}
                <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.enum.entryDisplay')}
                        </label>
                        <div
                            className="flex rounded-lg overflow-hidden shrink-0"
                            style={{ border: '1px solid var(--app-border)' }}
                        >
                            {(
                                [
                                    { key: 'text', label: t('wf.edit.style.text') },
                                    { key: 'icon-text', label: t('cfg.enum.iconText') },
                                    { key: 'icon', label: t('wf.edit.icon') },
                                ] as const
                            ).map(({ key, label }) => {
                                const active = ((o.entryDisplay as string) ?? 'text') === key;
                                return (
                                    <button
                                        key={key}
                                        onClick={() => setO({ entryDisplay: key })}
                                        className="text-[10px] px-2 py-1 transition-colors"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: 'none',
                                        }}
                                    >
                                        {label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>

                {/* Größe und Breite des Dropdowns (#679) — das Kreismenü hat keins */}
                <div className="space-y-1.5 pt-1" hidden={isCircle}>
                    <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('cfg.enum.selectSize')}
                        </label>
                        <div
                            className="flex rounded-lg overflow-hidden shrink-0"
                            style={{ border: '1px solid var(--app-border)' }}
                        >
                            {(
                                [
                                    { key: 'sm', label: t('common.sizeSmall') },
                                    { key: 'md', label: t('common.sizeMedium') },
                                    { key: 'lg', label: t('common.sizeLarge') },
                                ] as const
                            ).map(({ key, label }) => {
                                const active = ((o.selectSize as string) ?? 'sm') === key;
                                return (
                                    <button
                                        key={key}
                                        onClick={() => setO({ selectSize: key })}
                                        className="text-[10px] px-2 py-1 transition-colors"
                                        style={{
                                            background: active ? 'var(--accent)' : 'var(--app-bg)',
                                            color: active ? '#fff' : 'var(--text-secondary)',
                                            border: 'none',
                                        }}
                                    >
                                        {label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                        <div>
                            <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.enum.selectWidth')}
                            </label>
                            <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                                {t('cfg.enum.selectWidthHint')}
                            </p>
                        </div>
                        <input
                            type="number"
                            min={40}
                            max={600}
                            placeholder="auto"
                            value={(o.selectWidth as number | undefined) ?? ''}
                            onChange={(e) => {
                                const n = parseInt(e.target.value, 10);
                                setO({ selectWidth: Number.isFinite(n) && n > 0 ? n : undefined });
                            }}
                            className={`${fieldCls} shrink-0`}
                            style={{ ...iSty, width: '80px' }}
                        />
                    </div>
                </div>
            </ConfigSection>
            <ConfigSection title={t('cfg.section.behavior')} sectionKey="behavior">
                {/* Sicherheitsabfrage vor dem Schalten (#674) */}
                <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between gap-2">
                        <div>
                            <label className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.enum.confirm')}
                            </label>
                            <p className="text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                                {t('cfg.enum.confirmHint')}
                            </p>
                        </div>
                        <Toggle on={!!o.confirmAction} onClick={() => setO({ confirmAction: !o.confirmAction })} />
                    </div>
                    {o.confirmAction === true && (
                        <div style={{ borderLeft: '2px solid var(--app-border)', paddingLeft: 10, marginLeft: 2 }}>
                            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                                {t('cfg.enum.confirmText')}
                            </label>
                            <input
                                type="text"
                                value={(o.confirmText as string) ?? ''}
                                onChange={(e) => setO({ confirmText: e.target.value || undefined })}
                                placeholder={t('cfg.enum.confirmPlaceholder')}
                                className={`${fieldCls} w-full`}
                                style={iSty}
                            />
                        </div>
                    )}
                </div>
            </ConfigSection>
        </>
    );
}
