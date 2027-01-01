import { Database } from 'lucide-react';
import { SANDBOX_PRESETS, type SandboxPreset } from '../../utils/iframeSandbox';
import { useT } from '../../i18n';
import { EmbedMobileHeightField } from './EmbedMobileHeightField';
import { HtmlApiExamples } from './HtmlApiExamples';
import { Unavailable } from './Unavailable';
import { CodeTextarea } from '../common/CodeTextarea';

interface Props {
    options: Record<string, unknown>;
    onChange: (patch: Record<string, unknown>) => void;
    onOpenPicker: (key: 'htmlDatapoint' | 'valueDatapoint') => void;
    /** Interaction vs. click action (#773) — the selector lives with the iFrame config. */
    interactionSlot?: React.ReactNode;
}

const iCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
const iSty: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};

function Toggle({ value, onToggle }: { value: boolean; onToggle: () => void }) {
    return (
        <button
            onClick={onToggle}
            className="relative w-9 h-5 rounded-full transition-colors shrink-0"
            style={{ background: value ? 'var(--accent)' : 'var(--app-border)' }}
        >
            <span
                className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                style={{ left: value ? '18px' : '2px' }}
            />
        </button>
    );
}

export function HtmlConfig({ options: o, onChange, onOpenPicker, interactionSlot }: Props) {
    const t = useT();
    const set = (patch: Record<string, unknown>) => onChange(patch);

    return (
        <>
            {/* Datenpunkt */}
            <div>
                <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                    {t('cfg.html.dp')}
                </label>
                <div className="flex gap-1">
                    <input
                        type="text"
                        value={(o.htmlDatapoint as string) ?? ''}
                        onChange={(e) => set({ htmlDatapoint: e.target.value || undefined })}
                        placeholder={t('cfg.html.dpPh')}
                        className={`${iCls} flex-1 font-mono min-w-0`}
                        style={iSty}
                    />
                    <button
                        type="button"
                        onClick={() => onOpenPicker('htmlDatapoint')}
                        className="px-2 rounded-lg hover:opacity-80 shrink-0"
                        style={{
                            background: 'var(--app-bg)',
                            color: 'var(--text-secondary)',
                            border: '1px solid var(--app-border)',
                        }}
                        title={t('wf.edit.fromIoBroker')}
                    >
                        <Database size={13} />
                    </button>
                </div>
                <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                    {t('cfg.html.dpHint')}
                </p>
            </div>

            {/* Werte-Datenpunkt fuer {dp} */}
            <div>
                <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                    {t('cfg.html.valueDp')} <span className="font-mono">{'{dp}'}</span> {t('cfg.html.optional')}
                </label>
                <div className="flex gap-1">
                    <input
                        type="text"
                        value={(o.valueDatapoint as string) ?? ''}
                        onChange={(e) => set({ valueDatapoint: e.target.value || undefined })}
                        placeholder={t('cfg.html.valueDpPh')}
                        className={`${iCls} flex-1 font-mono min-w-0`}
                        style={iSty}
                    />
                    <button
                        type="button"
                        onClick={() => onOpenPicker('valueDatapoint')}
                        className="px-2 rounded-lg hover:opacity-80 shrink-0"
                        style={{
                            background: 'var(--app-bg)',
                            color: 'var(--text-secondary)',
                            border: '1px solid var(--app-border)',
                        }}
                        title={t('wf.edit.fromIoBroker')}
                    >
                        <Database size={13} />
                    </button>
                </div>
                <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                    {t('cfg.html.valueDpHintA')} <span className="font-mono">{'{dp}'}</span>{' '}
                    {t('cfg.html.valueDpHintB')}
                </p>
            </div>

            {/* Static HTML */}
            <div>
                <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                    {t('cfg.html.static')}
                </label>
                {/* Code editor with format button and syntax check, as in the CSS & JS tab (#1103). */}
                <CodeTextarea
                    value={(o.htmlContent as string) ?? ''}
                    onChange={(v) => set({ htmlContent: v || undefined })}
                    language="html"
                    placeholder={t('cfg.html.staticPh')}
                    minRows={6}
                    stickyToolbar={false}
                />
                <PlaceholderHint />
                <div className="mt-1.5">
                    <HtmlApiExamples
                        onInsert={(code) => {
                            const cur = (o.htmlContent as string) ?? '';
                            set({ htmlContent: cur ? `${cur.replace(/\s*$/, '')}\n${code}` : code });
                        }}
                    />
                </div>
            </div>

            {/* Nachkommastellen für Zahlen aus Platzhaltern */}
            <div className="flex items-center justify-between gap-2">
                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {t('cfg.html.decimals')}
                </label>
                <input
                    type="number"
                    min={0}
                    max={6}
                    value={(o.decimals as number | undefined) ?? ''}
                    onChange={(e) => set({ decimals: e.target.value === '' ? undefined : Number(e.target.value) })}
                    placeholder="global"
                    // iCls carries w-full, which beats a following w-20 in the
                    // stylesheet — the number field ran 100 px past the row.
                    className={`${iCls.replace('w-full ', '')} w-20 shrink-0`}
                    style={iSty}
                />
            </div>

            {/* Scrollable — moot under autoHeight, the frame takes the content's height (#940) */}
            <Unavailable reason={o.autoHeight === true ? t('cfg.html.scrollMoot') : undefined}>
                <div className="flex items-center justify-between">
                    <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {t('cfg.html.scrollable')}
                    </label>
                    <Toggle
                        value={(o.scrollable as boolean) ?? true}
                        onToggle={() => set({ scrollable: !((o.scrollable as boolean) ?? true) })}
                    />
                </div>
            </Unavailable>

            {interactionSlot}

            <EmbedMobileHeightField options={o} onChange={set} />

            {/* Datenpunkte schreiben (window.aura im iframe) */}
            <div>
                <div className="flex items-center justify-between">
                    <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {t('cfg.html.api')}
                    </label>
                    <Toggle
                        value={(o.htmlApi as boolean | undefined) ?? true}
                        onToggle={() => set({ htmlApi: !((o.htmlApi as boolean | undefined) ?? true) })}
                    />
                </div>
                <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                    {t('cfg.html.apiHintA')}{' '}
                    <span className="font-mono">aura.setState / toggle / getState / subscribe / sendTo</span>{' '}
                    {t('cfg.html.apiHintB')}
                </p>
            </div>

            {/* Sandbox */}
            <SandboxPicker
                preset={(o.sandboxPreset as SandboxPreset | undefined) ?? 'standard'}
                custom={(o.sandboxCustom as string | undefined) ?? ''}
                onChangePreset={(p) => set({ sandboxPreset: p })}
                onChangeCustom={(s) => set({ sandboxCustom: s || undefined })}
            />
        </>
    );
}

/** Kurzreferenz der Datenpunkt-Platzhalter — gilt für statisches HTML und für
 *  HTML, das aus einem Datenpunkt kommt. */
function PlaceholderHint() {
    const code = 'font-mono px-1 rounded';
    const codeSty: React.CSSProperties = { background: 'var(--app-bg)', border: '1px solid var(--app-border)' };
    const t = useT();
    return (
        <div
            className="text-[10px] mt-1 leading-relaxed space-y-0.5"
            style={{ color: 'var(--text-secondary)', opacity: 0.85 }}
        >
            <p>{t('cfg.html.ph.intro')}</p>
            <p>
                <span className={code} style={codeSty}>
                    {'{0_userdata.0.Temperatur}'}
                </span>{' '}
                {t('cfg.html.ph.anyDp')} ·{' '}
                <span className={code} style={codeSty}>
                    {'{dp}'}
                </span>{' '}
                {t('cfg.html.ph.mainDp')}
            </p>
            <p>
                {t('cfg.html.ph.json')}{' '}
                <span className={code} style={codeSty}>
                    {'{dp}#battery.soc'}
                </span>{' '}
                ·{' '}
                <span className={code} style={codeSty}>
                    {'{0_userdata.0.Akku?soc}'}
                </span>
            </p>
            <p>
                {t('cfg.html.ph.calc')}{' '}
                <span className={code} style={codeSty}>
                    {'{0_userdata.0.Netz;round(0)}'}
                </span>{' '}
                ·{' '}
                <span className={code} style={codeSty}>
                    {'{a:dp1;b:dp2;a + b}'}
                </span>{' '}
                ·{' '}
                <span className={code} style={codeSty}>
                    {"{{ 0_userdata.0.Netz < 0 ? '#0f0' : '#f00' }}"}
                </span>
            </p>
            <p style={{ opacity: 0.75 }}>
                {t('cfg.html.ph.cssA')} {'{ color: red }'} {t('cfg.html.ph.cssB')}
            </p>
        </div>
    );
}

function SandboxPicker({
    preset,
    custom,
    onChangePreset,
    onChangeCustom,
}: {
    preset: SandboxPreset;
    custom: string;
    onChangePreset: (p: SandboxPreset) => void;
    onChangeCustom: (s: string) => void;
}) {
    const t = useT();
    const info = SANDBOX_PRESETS.find((p) => p.value === preset) ?? SANDBOX_PRESETS[2];
    return (
        <div>
            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                {t('cfg.html.sandbox')}
            </label>
            <select
                value={preset}
                onChange={(e) => onChangePreset(e.target.value as SandboxPreset)}
                className={iCls}
                style={iSty}
            >
                {SANDBOX_PRESETS.map((p) => (
                    <option key={p.value} value={p.value}>
                        {t(p.labelKey)}
                    </option>
                ))}
            </select>
            <p className="text-[10px] mt-1 leading-tight" style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>
                {t(info.descriptionKey)}
            </p>
            {preset !== 'off' && preset !== 'custom' && info.flags && (
                <p
                    className="text-[10px] mt-0.5 font-mono leading-tight"
                    style={{ color: 'var(--text-secondary)', opacity: 0.5 }}
                >
                    {info.flags}
                </p>
            )}
            {preset === 'custom' && (
                <input
                    type="text"
                    value={custom}
                    onChange={(e) => onChangeCustom(e.target.value)}
                    placeholder="allow-scripts allow-forms"
                    className={`${iCls} font-mono mt-1`}
                    style={iSty}
                />
            )}
        </div>
    );
}
