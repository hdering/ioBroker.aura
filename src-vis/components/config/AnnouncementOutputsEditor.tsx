/**
 * „Ausgabe an Datenpunkte“ (#1049): the finished announcement text also goes into
 * foreign datapoints — the TTS state of SayIt, an Alexa
 * (`alexa2.N.Echo-Devices.<serial>.Commands.speak`) or a Sonos speaker, with
 * `volume;` in front when a volume is set. Shared by Admin → Ansagen and the
 * Zeitschaltuhr config (#918); the adapter writes them (lib/announcements.js
 * writeAnnouncementOutputs).
 */
import { useState } from 'react';
import { Database, Plus, Trash2 } from 'lucide-react';
import { DatapointPicker } from './DatapointPicker';
import { Unavailable } from './Unavailable';
import { useT } from '../../i18n';
import { announcementOutputPlaysFiles, type AnnouncementOutput } from '../../utils/announcements';

const inputCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
const inputStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};
const labelStyle: React.CSSProperties = { color: 'var(--text-secondary)' };
const smallBtnStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    border: '1px solid var(--app-border)',
    color: 'var(--text-primary)',
};

interface Props {
    outputs: AnnouncementOutput[] | undefined;
    /** Empty list → undefined, so an unused option leaves no trace in the config. */
    onOutputs: (next: AnnouncementOutput[] | undefined) => void;
    noDevices: boolean | undefined;
    onNoDevices: (next: boolean | undefined) => void;
}

export function AnnouncementOutputsEditor({ outputs, onOutputs, noDevices, onNoDevices }: Props) {
    const t = useT();
    const list = outputs ?? [];
    const [picking, setPicking] = useState<number | null>(null);

    const setOutputs = (next: AnnouncementOutput[]) => {
        onOutputs(next.length ? next : undefined);
        if (!next.length && noDevices) onNoDevices(undefined);
    };
    const patchOutput = (i: number, p: Partial<AnnouncementOutput>) =>
        setOutputs(list.map((o, j) => (j === i ? { ...o, ...p } : o)));

    return (
        <div data-aura-announcement-outputs="">
            <label className="text-[11px] mb-1 block" style={labelStyle}>
                {t('cfg.announceOut.label')}
            </label>
            <div className="space-y-1.5">
                {list.map((o, i) => (
                    <div key={i}>
                        <div className="flex items-center gap-1.5">
                            <input
                                type="text"
                                value={o.dp}
                                onChange={(e) => patchOutput(i, { dp: e.target.value })}
                                placeholder="alexa2.0.Echo-Devices.….Commands.speak"
                                className={`${inputCls} font-mono`}
                                style={inputStyle}
                                aria-label={t('cfg.announceOut.dp')}
                            />
                            <button
                                type="button"
                                onClick={() => setPicking(i)}
                                title={t('cfg.announceOut.pick')}
                                className="shrink-0 p-2 rounded-lg hover:opacity-80"
                                style={smallBtnStyle}
                            >
                                <Database size={12} />
                            </button>
                            <input
                                type="number"
                                min={0}
                                max={100}
                                value={o.volume ?? ''}
                                onChange={(e) =>
                                    patchOutput(i, {
                                        volume:
                                            e.target.value === ''
                                                ? undefined
                                                : Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))),
                                    })
                                }
                                placeholder={t('cfg.announceOut.volumePlaceholder')}
                                title={t('cfg.announceOut.volumeTitle')}
                                className={`${inputCls} font-mono`}
                                style={{ ...inputStyle, maxWidth: 84 }}
                                aria-label={t('cfg.announceOut.volume')}
                            />
                            <button
                                type="button"
                                onClick={() => setOutputs(list.filter((_, j) => j !== i))}
                                title={t('cfg.announceOut.remove')}
                                className="shrink-0 p-2 rounded-lg hover:opacity-80"
                                style={{ ...smallBtnStyle, color: 'var(--accent-red)' }}
                            >
                                <Trash2 size={12} />
                            </button>
                        </div>
                        {announcementOutputPlaysFiles(o.dp) && (
                            <p
                                className="text-[11px] mt-1"
                                style={{ color: 'var(--accent-yellow)' }}
                                data-aura-announcement-sonos-hint=""
                            >
                                {t('cfg.announceOut.sonosHint')}
                            </p>
                        )}
                    </div>
                ))}
                <button
                    type="button"
                    onClick={() => setOutputs([...list, { dp: '' }])}
                    className="flex items-center gap-1.5 text-[11px] px-2 py-1 rounded-lg hover:opacity-80"
                    style={{ ...smallBtnStyle, color: 'var(--accent)' }}
                >
                    <Plus size={11} /> {t('cfg.announceOut.add')}
                </button>
            </div>
            <Unavailable reason={list.length ? undefined : t('cfg.announceOut.first')}>
                <label className="flex items-center gap-2 text-xs cursor-pointer select-none mt-2">
                    <input
                        type="checkbox"
                        checked={!!noDevices && list.length > 0}
                        onChange={(e) => onNoDevices(e.target.checked || undefined)}
                        data-field="announceNoDevices"
                    />
                    <span style={{ color: 'var(--text-primary)' }}>{t('cfg.announceOut.noDevices')}</span>
                </label>
            </Unavailable>
            <p className="text-[11px] mt-1" style={labelStyle}>
                {t('cfg.announceOut.hint')}
            </p>
            {picking !== null && (
                <DatapointPicker
                    currentValue={list[picking]?.dp ?? ''}
                    onSelect={(id) => {
                        patchOutput(picking, { dp: id });
                        setPicking(null);
                    }}
                    onClose={() => setPicking(null)}
                />
            )}
        </div>
    );
}
