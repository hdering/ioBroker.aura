/**
 * „Ausgabe an Datenpunkte“ (#1049): the finished announcement text also goes into
 * foreign datapoints — the TTS state of SayIt, an Alexa
 * (`alexa2.N.Echo-Devices.<serial>.Commands.speak`) or a Sonos speaker, with
 * `volume;` in front when a volume is set. Shared by Admin → Ansagen and the
 * Zeitschaltuhr config (#918); the adapter writes them (lib/announcements.js
 * writeAnnouncementOutputs).
 *
 * „Lautsprecher suchen“ lists the speakers found in the datapoint cache
 * (utils/speakerDetectors.ts) to tick on and off, like the device search of the
 * media player; a free datapoint can still be entered by hand.
 */

/** From this many finds on the list gets a search field. */
const SEARCH_FROM = 7;
import { useState } from 'react';
import { Check, Database, Plus, Search, Trash2 } from 'lucide-react';
import { DatapointPicker } from './DatapointPicker';
import { Unavailable } from './Unavailable';
import { useT } from '../../i18n';
import { announcementOutputPlaysFiles, type AnnouncementOutput } from '../../utils/announcements';
import { ensureDatapointCache, lookupDeviceName } from '../../hooks/useDatapointList';
import {
    detectSpeakers,
    speakerAdapterTitle,
    speakerMatches,
    type DetectedSpeaker,
} from '../../utils/speakerDetectors';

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
    const [speakers, setSpeakers] = useState<DetectedSpeaker[] | null>(null);
    const [detecting, setDetecting] = useState(false);
    const [query, setQuery] = useState('');

    const setOutputs = (next: AnnouncementOutput[]) => {
        onOutputs(next.length ? next : undefined);
        if (!next.length && noDevices) onNoDevices(undefined);
    };
    const patchOutput = (i: number, p: Partial<AnnouncementOutput>) =>
        setOutputs(list.map((o, j) => (j === i ? { ...o, ...p } : o)));

    const runDetection = async () => {
        setDetecting(true);
        try {
            setSpeakers(detectSpeakers(await ensureDatapointCache(), lookupDeviceName));
        } catch {
            setSpeakers([]);
        } finally {
            setDetecting(false);
        }
    };
    const isAdded = (dp: string) => list.some((o) => o.dp.trim() === dp);
    const toggleSpeaker = (dp: string) =>
        setOutputs(isAdded(dp) ? list.filter((o) => o.dp.trim() !== dp) : [...list.filter((o) => o.dp.trim()), { dp }]);
    /** "Alexa · Wohnzimmer" under a row, from the search or the loaded cache. */
    const rowLabel = (dp: string): string | null => {
        const id = dp.trim();
        if (!id) return null;
        const hit = speakers?.find((x) => x.dp === id);
        if (hit) return `${speakerAdapterTitle(hit.adapter)} · ${hit.label}`;
        const name = lookupDeviceName(id);
        return name ? `${speakerAdapterTitle(id.split('.')[0])} · ${name}` : null;
    };
    const shown = speakers?.filter((x) => speakerMatches(x, query)) ?? [];

    return (
        <div data-aura-announcement-outputs="">
            <div className="flex items-center justify-between mb-1">
                <label className="text-[11px]" style={labelStyle}>
                    {t('cfg.announceOut.label')}
                </label>
                <button
                    type="button"
                    onClick={() => void runDetection()}
                    disabled={detecting}
                    className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded hover:opacity-80 disabled:opacity-50"
                    style={{
                        background: 'var(--accent)22',
                        color: 'var(--accent)',
                        border: '1px solid var(--accent)44',
                    }}
                    data-aura-speaker-search=""
                >
                    <Search size={10} /> {detecting ? '…' : t('cfg.announceOut.detect')}
                </button>
            </div>
            {speakers !== null && (
                <div className="mb-2 space-y-1" data-aura-speaker-list="">
                    {speakers.length === 0 ? (
                        <p className="text-[11px]" style={labelStyle}>
                            {t('cfg.announceOut.noSpeakers')}
                        </p>
                    ) : (
                        <>
                            {speakers.length >= SEARCH_FROM && (
                                <input
                                    type="text"
                                    value={query}
                                    onChange={(e) => setQuery(e.target.value)}
                                    placeholder={t('cfg.announceOut.filter')}
                                    className={inputCls}
                                    style={inputStyle}
                                    aria-label={t('cfg.announceOut.filter')}
                                />
                            )}
                            <div className="space-y-1 max-h-64 overflow-y-auto">
                                {shown.map((sp) => {
                                    const on = isAdded(sp.dp);
                                    return (
                                        <button
                                            key={sp.dp}
                                            type="button"
                                            onClick={() => toggleSpeaker(sp.dp)}
                                            className="w-full flex items-center gap-2 text-left text-[11px] px-2.5 py-1.5 rounded-lg hover:opacity-80"
                                            style={{
                                                background: on ? 'var(--accent)18' : 'var(--app-bg)',
                                                color: 'var(--text-primary)',
                                                border: `1px solid ${on ? 'var(--accent)66' : 'var(--app-border)'}`,
                                            }}
                                            title={sp.dp}
                                            aria-pressed={on}
                                            data-speaker-dp={sp.dp}
                                        >
                                            <span
                                                className="shrink-0 w-3.5 h-3.5 rounded flex items-center justify-center"
                                                style={{
                                                    background: on ? 'var(--accent)' : 'transparent',
                                                    border: `1px solid ${on ? 'var(--accent)' : 'var(--app-border)'}`,
                                                }}
                                            >
                                                {on && <Check size={10} color="#fff" />}
                                            </span>
                                            <span className="font-medium truncate">{sp.label}</span>
                                            {sp.room && sp.room !== sp.label && (
                                                <span className="truncate" style={labelStyle}>
                                                    {sp.room}
                                                </span>
                                            )}
                                            <span className="ml-auto shrink-0 opacity-50">
                                                {speakerAdapterTitle(sp.adapter)}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </>
                    )}
                </div>
            )}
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
                        {rowLabel(o.dp) && (
                            <p className="text-[10px] mt-0.5 pl-1" style={labelStyle} data-aura-output-label="">
                                {rowLabel(o.dp)}
                            </p>
                        )}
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
