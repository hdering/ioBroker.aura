/**
 * Edit-dialog section of the Schaltzentrale (#1096): which kinds it lists, how it
 * groups them and which filter it starts with. The on/off fields (filter chips,
 * place, unpublished entries) are in the frame's visibility section.
 */
import { useState } from 'react';
import { ScrollText } from 'lucide-react';
import type { WidgetConfig } from '../../types';
import { useT } from '../../i18n';
import { AUTOMATION_KINDS, type AutomationKind } from '../../utils/automationRegistry';
import { ConfigSection, SubGroup } from './ConfigSection';
import { AutomationScriptPicker, parseReleasedScripts } from './AutomationScriptPicker';

const inputCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
const inputStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};
const hintCls = 'text-[10px] mt-0.5';
const hintStyle: React.CSSProperties = { color: 'var(--text-secondary)', opacity: 0.7 };

interface Props {
    config: WidgetConfig;
    onConfigChange: (config: WidgetConfig) => void;
}

export function AutomationConfig({ config, onConfigChange }: Props) {
    const t = useT();
    const o = config.options ?? {};
    const set = (patch: Record<string, unknown>) => onConfigChange({ ...config, options: { ...o, ...patch } });
    const stored = Array.isArray(o.kinds) ? (o.kinds as AutomationKind[]) : [];
    const kinds = stored.length ? stored : [...AUTOMATION_KINDS];
    const toggleKind = (k: AutomationKind) => {
        const next = kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k];
        // All (or none) = the default: nothing stored, so a later kind shows up on its own.
        set({ kinds: next.length && next.length < AUTOMATION_KINDS.length ? next : undefined });
    };
    const scripts = parseReleasedScripts(o.scripts);
    const [pickScripts, setPickScripts] = useState(false);

    return (
        <div className="space-y-2.5">
            <ConfigSection title={t('cfg.section.settings')} sectionKey="settings">
                <SubGroup title={t('automation.cfg.kinds')}>
                    <div className="flex flex-wrap gap-3">
                        {AUTOMATION_KINDS.map((k) => (
                            <label key={k} className="flex items-center gap-1.5 text-xs" data-field={`kind-${k}`}>
                                <input type="checkbox" checked={kinds.includes(k)} onChange={() => toggleKind(k)} />
                                {t(`automation.kind.${k}`)}
                            </label>
                        ))}
                    </div>
                </SubGroup>
                <SubGroup title={t('automation.kind.script')}>
                    <button
                        onClick={() => setPickScripts(true)}
                        className="w-full flex items-center justify-center gap-1.5 text-xs px-2.5 py-2 rounded-lg hover:opacity-80"
                        style={inputStyle}
                        data-field="scripts"
                        data-testid="automation-scripts-open"
                    >
                        <ScrollText size={13} />
                        {t('automation.cfg.scriptsButton', { n: scripts.length })}
                    </button>
                    <p className={hintCls} style={hintStyle}>
                        {t('automation.cfg.scriptsHint')}
                    </p>
                    {pickScripts && (
                        <AutomationScriptPicker
                            value={scripts}
                            onChange={(next) => set({ scripts: next.length ? next : undefined })}
                            onClose={() => setPickScripts(false)}
                        />
                    )}
                </SubGroup>
                <SubGroup title={t('automation.cfg.groupBy')}>
                    <select
                        value={(o.groupBy as string) ?? 'kind'}
                        onChange={(e) => set({ groupBy: e.target.value === 'kind' ? undefined : e.target.value })}
                        className={inputCls}
                        style={inputStyle}
                        data-field="groupBy"
                    >
                        <option value="kind">{t('automation.cfg.groupBy.kind')}</option>
                        <option value="room">{t('automation.cfg.groupBy.room')}</option>
                        <option value="location">{t('automation.cfg.groupBy.location')}</option>
                        <option value="none">{t('automation.cfg.groupBy.none')}</option>
                    </select>
                    <p className={hintCls} style={hintStyle}>
                        {t('automation.cfg.groupByHint')}
                    </p>
                </SubGroup>
                <SubGroup title={t('automation.cfg.filterMode')}>
                    <select
                        value={o.filterMode === 'active' ? 'active' : 'all'}
                        onChange={(e) => set({ filterMode: e.target.value === 'active' ? 'active' : undefined })}
                        className={inputCls}
                        style={inputStyle}
                        data-field="filterMode"
                    >
                        <option value="all">{t('automation.cfg.filterMode.all')}</option>
                        <option value="active">{t('automation.cfg.filterMode.active')}</option>
                    </select>
                </SubGroup>
            </ConfigSection>
        </div>
    );
}
