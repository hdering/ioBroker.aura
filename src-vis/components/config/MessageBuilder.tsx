import { useMemo, useState } from 'react';
import { Copy, Database, Plus, Trash2, X } from 'lucide-react';
import { DatapointPicker } from './DatapointPicker';
import { useDashboardStore } from '../../store/dashboardStore';
import { usePopupConfigStore } from '../../store/popupConfigStore';
import { substituteItemVars } from '../../utils/nameFilter';
import { ColorPicker } from '../common/ColorPicker';
import type {
    MessageAlign,
    MessageAppearance,
    MessageDraft,
    MessagePosition,
    MessageSeverity,
    MessageTimeFormat,
} from '../../types';
import { t, useT } from '../../i18n';

/**
 * Form → JSON builder for a message payload.
 *
 * This is the answer to "how do I enter a message" from issue #429: every field
 * of the wire format has a control, and the JSON it produces is shown next to it,
 * ready to copy into a script. It deliberately emits only the fields that differ
 * from the defaults — a payload full of redundant keys is harder to read and
 * pins values the admin defaults were meant to supply.
 *
 * Shared by Admin → Meldungen and the "Meldung senden" condition effect.
 */

export const MESSAGE_POSITIONS: { value: MessagePosition; label: string }[] = [
    {
        value: 'top-left',
        get label() {
            return t('cfg.message.pos.topLeft');
        },
    },
    {
        value: 'top-center',
        get label() {
            return t('cfg.message.pos.topCenter');
        },
    },
    {
        value: 'top-right',
        get label() {
            return t('cfg.message.pos.topRight');
        },
    },
    {
        value: 'center-left',
        get label() {
            return t('cfg.message.pos.centerLeft');
        },
    },
    {
        value: 'center',
        get label() {
            return t('cfg.message.pos.center');
        },
    },
    {
        value: 'center-right',
        get label() {
            return t('cfg.message.pos.centerRight');
        },
    },
    {
        value: 'bottom-left',
        get label() {
            return t('cfg.message.pos.bottomLeft');
        },
    },
    {
        value: 'bottom-center',
        get label() {
            return t('cfg.message.pos.bottomCenter');
        },
    },
    {
        value: 'bottom-right',
        get label() {
            return t('cfg.message.pos.bottomRight');
        },
    },
];

export const MESSAGE_APPEARANCES: { value: MessageAppearance; label: string; hint: string }[] = [
    {
        value: 'bar',
        get label() {
            return t('cfg.message.app.bar');
        },
        get hint() {
            return t('cfg.message.app.barHint');
        },
    },
    {
        value: 'filled',
        get label() {
            return t('cfg.message.app.filled');
        },
        get hint() {
            return t('cfg.message.app.filledHint');
        },
    },
    {
        value: 'outline',
        get label() {
            return t('cfg.message.app.outline');
        },
        get hint() {
            return t('cfg.message.app.outlineHint');
        },
    },
    {
        value: 'plain',
        get label() {
            return t('cfg.message.app.plain');
        },
        get hint() {
            return t('cfg.message.app.plainHint');
        },
    },
];

export const MESSAGE_ALIGNS: { value: MessageAlign; label: string }[] = [
    {
        value: 'left',
        get label() {
            return t('cfg.message.align.left');
        },
    },
    {
        value: 'center',
        get label() {
            return t('cfg.message.pos.center');
        },
    },
    {
        value: 'right',
        get label() {
            return t('cfg.message.align.right');
        },
    },
];

export const MESSAGE_TIME_FORMATS: { value: MessageTimeFormat; label: string }[] = [
    {
        value: 'time',
        get label() {
            return t('cfg.message.time.time');
        },
    },
    {
        value: 'datetime',
        get label() {
            return t('cfg.message.time.datetime');
        },
    },
];

export const MESSAGE_SEVERITIES: { value: MessageSeverity; label: string; color: string }[] = [
    {
        value: 'info',
        get label() {
            return t('messages.severity.info');
        },
        color: '#3b82f6',
    },
    {
        value: 'success',
        get label() {
            return t('messages.severity.success');
        },
        color: '#22c55e',
    },
    {
        value: 'warning',
        get label() {
            return t('messages.severity.warning');
        },
        color: '#f59e0b',
    },
    {
        value: 'error',
        get label() {
            return t('messages.severity.error');
        },
        color: '#ef4444',
    },
];

export type { MessageDraft };

/** Starting point for the "Tabelle einfügen" button — the shape people ask for most. */
const TABLE_SNIPPET = `<table>
  <tr><th>Raum</th><th>Temperatur</th></tr>
  <tr><td>Bad</td><td>[[alias.0.Bad.TIST]] °C</td></tr>
  <tr><td>Küche</td><td>[[alias.0.Kueche.TIST]] °C</td></tr>
</table>`;

export function emptyDraft(): MessageDraft {
    return {
        id: '',
        severity: 'info',
        title: '',
        text: '',
        html: '',
        image: '',
        icon: '',
        view: '',
        dp: '',
        position: '',
        durationSec: '',
        requireAck: false,
        priority: '',
        width: '',
        height: '',
        transparency: '',
        appearance: '',
        align: '',
        showTime: '',
        color: '',
        background: '',
        textColor: '',
        ackDp: '',
        ackValue: '',
        persist: true,
        speak: '',
        actions: [],
        targetClients: '',
        targetLayout: '',
        targetTab: '',
    };
}

/**
 * Draft → the JSON a script would write. Only non-default fields are emitted.
 *
 * Reads persisted data (a condition's stored `notify` draft), so it must survive
 * a draft written before a field existed — every accessor tolerates undefined
 * rather than assuming the current shape.
 */
export function draftToPayload(d: MessageDraft): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    const str = (v: string | undefined) => (typeof v === 'string' ? v.trim() : '');
    const num = (v: string | undefined) => {
        if (typeof v !== 'string' || v.trim() === '') return undefined;
        const n = Number(v);
        return Number.isFinite(n) ? n : undefined;
    };

    if (str(d.id)) out.id = str(d.id);
    if (d.severity !== 'info') out.severity = d.severity;
    for (const key of ['title', 'text', 'html', 'image', 'icon', 'view', 'dp', 'ackDp'] as const) {
        if (str(d[key])) out[key] = str(d[key]);
    }
    if (out.ackDp && str(d.ackValue)) out.ackValue = str(d.ackValue);
    if (d.position) out.position = d.position;
    const duration = num(d.durationSec);
    if (duration !== undefined) out.durationSec = duration;
    if (d.requireAck) out.requireAck = true;
    const priority = num(d.priority);
    if (priority) out.priority = priority;
    for (const key of ['width', 'height', 'transparency'] as const) {
        const n = num(d[key]);
        if (n) out[key] = n;
    }
    if (d.appearance) out.appearance = d.appearance;
    if (d.align) out.align = d.align;
    // 'off' has to travel as an explicit false — leaving it out would let the admin
    // default switch the timestamp back on.
    if (d.showTime === 'off') out.showTime = false;
    else if (d.showTime) {
        out.showTime = true;
        out.timeFormat = d.showTime;
    }
    for (const key of ['color', 'background', 'textColor'] as const) {
        if (str(d[key])) out[key] = str(d[key]);
    }
    if (!d.persist) out.persist = false;
    // 'off' travels as an explicit false, otherwise the severity default could switch it on.
    if (d.speak === 'on') out.speak = true;
    else if (d.speak === 'off') out.speak = false;

    const actions = (Array.isArray(d.actions) ? d.actions : [])
        .filter((a) => str(a?.label) && str(a?.dp))
        .map((a) => ({
            label: str(a.label),
            dp: str(a.dp),
            ...(str(a.value) ? { value: str(a.value) } : {}),
            ...(a.close === false ? { close: false } : {}),
        }));
    if (actions.length) out.actions = actions;

    const target: Record<string, unknown> = {};
    const clients = str(d.targetClients)
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
    if (clients.length) target.clients = clients;
    if (str(d.targetLayout)) target.layout = str(d.targetLayout);
    if (str(d.targetTab)) target.tab = str(d.targetTab);
    if (Object.keys(target).length) out.target = target;

    return out;
}

// ── Shared field styles (mirrors AdminPopups) ─────────────────────────────────

const inputCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
const inputStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};
const labelStyle: React.CSSProperties = { color: 'var(--text-secondary)' };

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
    return (
        <div>
            <label className="text-[11px] block mb-1" style={labelStyle}>
                {label}
            </label>
            {children}
            {hint && (
                <p className="text-[10px] mt-1 opacity-70" style={labelStyle}>
                    {hint}
                </p>
            )}
        </div>
    );
}

/** Text field plus the ioBroker browse button — same shape as ConditionEditor's clause row. */
function DpField({
    value,
    onChange,
    placeholder,
}: {
    value: string;
    onChange: (v: string) => void;
    placeholder?: string;
}) {
    const t = useT();
    const [picking, setPicking] = useState(false);
    return (
        <div className="flex items-center gap-1">
            <input
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholder ?? t('cfg.message.dpPh')}
                className={`${inputCls} font-mono flex-1 min-w-0`}
                style={inputStyle}
            />
            <button
                onClick={() => setPicking(true)}
                className="px-2 py-2 rounded-lg hover:opacity-80 shrink-0"
                style={{
                    background: 'var(--app-bg)',
                    color: 'var(--text-secondary)',
                    border: '1px solid var(--app-border)',
                }}
                title={t('wf.edit.fromIoBroker')}
            >
                <Database size={12} />
            </button>
            {picking && <DatapointPicker currentValue={value} onSelect={onChange} onClose={() => setPicking(false)} />}
        </div>
    );
}

/** Colour swatch plus a free-text field — a CSS name or var(--accent) is valid too. */
function ColorField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
    const t = useT();
    return (
        <div className="flex items-center gap-1">
            {/* The shared picker, not a native input: transparency, the theme
                colours and the light/dark pair all live in it (#689). */}
            <ColorPicker
                value={value || '#ef4444'}
                // Not a widget option — nothing would resolve a datapoint binding here (#747).
                binding={false}
                unset={!value}
                onChange={(v) => onChange(v)}
                title={t('cfg.message.pickColor')}
                className="w-7 h-7 rounded shrink-0 cursor-pointer"
                style={{ width: 28, height: 28, background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
            />
            <input
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder="—"
                className={`${inputCls} font-mono min-w-0`}
                style={inputStyle}
            />
            {value && (
                <button
                    onClick={() => onChange('')}
                    className="shrink-0 w-6 h-6 flex items-center justify-center rounded hover:opacity-70"
                    style={{ color: 'var(--text-secondary)' }}
                    title={t('common.reset')}
                >
                    <X size={11} />
                </button>
            )}
        </div>
    );
}

function Toggle({
    label,
    hint,
    value,
    onChange,
}: {
    label: string;
    hint?: string;
    value: boolean;
    onChange: (v: boolean) => void;
}) {
    return (
        <div className="flex items-center justify-between gap-3">
            <div className="flex flex-col">
                <span className="text-[11px]" style={labelStyle}>
                    {label}
                </span>
                {hint && (
                    <span className="text-[10px] opacity-60" style={labelStyle}>
                        {hint}
                    </span>
                )}
            </div>
            <button
                onClick={() => onChange(!value)}
                className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                style={{ background: value ? 'var(--accent)' : 'var(--app-border)' }}
            >
                <span
                    className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                    style={{ left: value ? '18px' : '2px' }}
                />
            </button>
        </div>
    );
}

/**
 * What `{{dp}}` & co. resolve to in this message — shown wherever the builder is
 * opened from a condition (issue #605). The example is resolved live so the user
 * sees a real datapoint id instead of an abstract rule.
 */
function RowVarsHint({ rowDp, perRow }: { rowDp: string; perRow?: boolean }) {
    const t = useT();
    const example = substituteItemVars('[[{{parent}}.NAME]]', rowDp);
    return (
        <div
            className="text-[10px] rounded-lg px-2.5 py-2 leading-relaxed"
            style={{
                background: 'var(--app-bg)',
                border: '1px solid var(--app-border)',
                color: 'var(--text-secondary)',
            }}
        >
            <b style={{ color: 'var(--text-primary)' }}>
                {perRow ? t('cfg.message.vars.row') : t('cfg.message.vars.widgetDp')}
            </b>
            {perRow ? ` — ${t('cfg.message.vars.perRow')} ` : ' — '}
            {t('cfg.message.vars.intro')} <code>{'{{dp}}'}</code> ({t('cfg.message.vars.dp')}),{' '}
            <code>{'{{parent}}'}</code> ({t('cfg.message.vars.parent')}), <code>{'{{parent2}}'}</code> (
            {t('cfg.message.vars.parent2')}) {t('cfg.message.vars.and')} <code>{'{{name}}'}</code> (
            {t('cfg.message.vars.name')}).
            <br />
            {t('cfg.message.vars.example')} <code>{'[[{{parent}}.NAME]]'}</code> → <code>{example}</code> —{' '}
            {t('cfg.message.vars.live')}
        </div>
    );
}

interface Props {
    draft: MessageDraft;
    onChange: (draft: MessageDraft) => void;
    /** Extra buttons under the JSON preview (e.g. "Test senden"). */
    actions?: React.ReactNode;
    /**
     * Datapoint the `{{dp}}` / `{{parent}}` / `{{name}}` variables will resolve
     * against when this message is sent from a condition (issue #605). Used for the
     * preview only — the substitution itself happens at send time.
     */
    rowDp?: string;
    /** The rule fires per list entry, so `rowDp` is only a sample row. */
    perRow?: boolean;
}

export function MessageBuilder({ draft, onChange, actions, rowDp, perRow }: Props) {
    const t = useT();
    const layouts = useDashboardStore((s) => s.layouts);
    const views = usePopupConfigStore((s) => s.views);
    const [copied, setCopied] = useState(false);

    const set = (patch: Partial<MessageDraft>) => onChange({ ...draft, ...patch });
    const json = useMemo(() => JSON.stringify(draftToPayload(draft), null, 2), [draft]);
    const appearanceHint =
        MESSAGE_APPEARANCES.find((a) => a.value === draft.appearance)?.hint ?? t('cfg.message.appearanceHint');

    const tabsOfLayout = useMemo(() => {
        const layout = layouts.find((l) => (l.slug ?? l.id) === draft.targetLayout);
        return (layout?.sections ?? []).flatMap((sec) => sec.tabs.map((tab) => ({ tab, sectionName: sec.name })));
    }, [layouts, draft.targetLayout]);

    const copy = () => {
        void navigator.clipboard?.writeText(json).then(
            () => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
            },
            () => setCopied(false),
        );
    };

    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            {/* ── Form ── */}
            <div className="flex flex-col gap-3">
                <Field label={t('cfg.message.severity')}>
                    <div className="flex gap-1 flex-wrap">
                        {MESSAGE_SEVERITIES.map((s) => {
                            const on = draft.severity === s.value;
                            return (
                                <button
                                    key={s.value}
                                    onClick={() => set({ severity: s.value })}
                                    className="text-xs px-3 py-1.5 rounded-lg transition-colors"
                                    style={{
                                        background: on ? s.color : 'var(--app-bg)',
                                        color: on ? '#fff' : 'var(--text-secondary)',
                                        border: `1px solid ${on ? s.color : 'var(--app-border)'}`,
                                    }}
                                >
                                    {s.label}
                                </button>
                            );
                        })}
                    </div>
                </Field>

                {rowDp && <RowVarsHint rowDp={rowDp} perRow={perRow} />}

                <Field label={t('cfg.message.title')} hint={t('cfg.message.titleHint')}>
                    <input
                        value={draft.title}
                        onChange={(e) => set({ title: e.target.value })}
                        placeholder={t('cfg.message.titlePh')}
                        className={inputCls}
                        style={inputStyle}
                    />
                </Field>

                <Field label={t('cfg.message.text')} hint={t('cfg.message.textHint')}>
                    <textarea
                        value={draft.text}
                        onChange={(e) => set({ text: e.target.value })}
                        rows={3}
                        placeholder={t('cfg.message.textPh')}
                        className={inputCls}
                        style={inputStyle}
                    />
                    <button
                        onClick={() => set({ text: TABLE_SNIPPET })}
                        className="mt-1 text-[10px] px-2 py-0.5 rounded-full"
                        style={{
                            background: 'var(--app-bg)',
                            color: 'var(--text-secondary)',
                            border: '1px solid var(--app-border)',
                        }}
                        title={t('cfg.message.tableTitle')}
                    >
                        {t('cfg.message.table')}
                    </button>
                </Field>

                <details>
                    <summary className="text-[11px] cursor-pointer select-none" style={labelStyle}>
                        {t('cfg.message.otherContent')}
                    </summary>
                    <div className="flex flex-col gap-3 pt-2">
                        <Field label={t('cfg.message.image')} hint={t('cfg.message.imageHint')}>
                            <input
                                value={draft.image}
                                onChange={(e) => set({ image: e.target.value })}
                                className={inputCls}
                                style={inputStyle}
                            />
                        </Field>
                        <Field label={t('cfg.message.view')} hint={t('cfg.message.viewHint')}>
                            <select
                                value={draft.view}
                                onChange={(e) => set({ view: e.target.value })}
                                className={inputCls}
                                style={inputStyle}
                            >
                                <option value="">{t('cfg.message.none')}</option>
                                {views.map((v) => (
                                    <option key={v.id} value={v.name}>
                                        {v.name}
                                    </option>
                                ))}
                            </select>
                        </Field>
                        {draft.view && (
                            <Field label={t('cfg.message.viewDp', { v: '{{dp}}' })}>
                                <DpField value={draft.dp} onChange={(v) => set({ dp: v })} />
                            </Field>
                        )}
                        <Field label={t('wf.edit.icon')} hint={t('cfg.message.iconHint')}>
                            <input
                                value={draft.icon}
                                onChange={(e) => set({ icon: e.target.value })}
                                className={inputCls}
                                style={inputStyle}
                            />
                        </Field>
                    </div>
                </details>

                <div className="grid grid-cols-2 gap-3">
                    <Field label={t('wf.edit.position')} hint={t('cfg.message.positionHint')}>
                        <select
                            value={draft.position}
                            onChange={(e) => set({ position: e.target.value as MessageDraft['position'] })}
                            className={inputCls}
                            style={inputStyle}
                        >
                            <option value="">{t('cfg.message.default')}</option>
                            {MESSAGE_POSITIONS.map((p) => (
                                <option key={p.value} value={p.value}>
                                    {p.label}
                                </option>
                            ))}
                        </select>
                    </Field>
                    <Field label={t('cfg.message.duration')} hint={t('cfg.message.durationHint')}>
                        <input
                            type="number"
                            min={0}
                            value={draft.durationSec}
                            onChange={(e) => set({ durationSec: e.target.value })}
                            placeholder={t('cfg.message.durationPh')}
                            className={`${inputCls} font-mono`}
                            style={inputStyle}
                        />
                    </Field>
                </div>

                <div className="grid grid-cols-2 gap-3">
                    <Field label={t('cfg.message.appearance')} hint={appearanceHint}>
                        <select
                            value={draft.appearance}
                            onChange={(e) => set({ appearance: e.target.value as MessageDraft['appearance'] })}
                            className={inputCls}
                            style={inputStyle}
                        >
                            <option value="">{t('cfg.message.default')}</option>
                            {MESSAGE_APPEARANCES.map((a) => (
                                <option key={a.value} value={a.value}>
                                    {a.label}
                                </option>
                            ))}
                        </select>
                    </Field>
                    <Field label={t('cfg.message.align')}>
                        <select
                            value={draft.align}
                            onChange={(e) => set({ align: e.target.value as MessageDraft['align'] })}
                            className={inputCls}
                            style={inputStyle}
                        >
                            <option value="">{t('cfg.message.default')}</option>
                            {MESSAGE_ALIGNS.map((a) => (
                                <option key={a.value} value={a.value}>
                                    {a.label}
                                </option>
                            ))}
                        </select>
                    </Field>
                    <Field label={t('cfg.message.showTime')} hint={t('cfg.message.showTimeHint')}>
                        <select
                            value={draft.showTime ?? ''}
                            onChange={(e) => set({ showTime: e.target.value as MessageDraft['showTime'] })}
                            className={inputCls}
                            style={inputStyle}
                        >
                            <option value="">{t('cfg.message.default')}</option>
                            <option value="off">{t('cfg.message.showTimeOff')}</option>
                            {MESSAGE_TIME_FORMATS.map((f) => (
                                <option key={f.value} value={f.value}>
                                    {f.label}
                                </option>
                            ))}
                        </select>
                    </Field>
                </div>

                <div className="grid grid-cols-3 gap-2">
                    <Field label={t('wf.edit.header.color')} hint={t('cfg.message.colorHint')}>
                        <ColorField value={draft.color} onChange={(v) => set({ color: v })} />
                    </Field>
                    <Field label={t('wf.edit.style.bg')} hint={t('cfg.message.bgHint')}>
                        <ColorField value={draft.background} onChange={(v) => set({ background: v })} />
                    </Field>
                    <Field label={t('cfg.message.textColor')} hint={t('cfg.message.textColorHint')}>
                        <ColorField value={draft.textColor} onChange={(v) => set({ textColor: v })} />
                    </Field>
                </div>

                <Toggle
                    label={t('cfg.message.requireAck')}
                    hint={t('cfg.message.requireAckHint')}
                    value={draft.requireAck}
                    onChange={(v) => set({ requireAck: v })}
                />
                <Toggle
                    label={t('cfg.message.persist')}
                    hint={t('cfg.message.persistHint')}
                    value={draft.persist}
                    onChange={(v) => set({ persist: v })}
                />
                <Field label={t('cfg.message.speak')} hint={t('cfg.message.speakHint')}>
                    <select
                        data-aura-msg-speak=""
                        value={draft.speak ?? ''}
                        onChange={(e) => set({ speak: e.target.value as MessageDraft['speak'] })}
                        className={inputCls}
                        style={inputStyle}
                    >
                        <option value="">{t('cfg.message.speakDefault')}</option>
                        <option value="on">{t('cfg.message.speak')}</option>
                        <option value="off">{t('cfg.message.speakOff')}</option>
                    </select>
                </Field>

                <details>
                    <summary className="text-[11px] cursor-pointer select-none" style={labelStyle}>
                        {t('cfg.message.more')}
                    </summary>
                    <div className="flex flex-col gap-3 pt-2">
                        <div className="grid grid-cols-3 gap-2">
                            <Field label={t('cfg.message.width')}>
                                <input
                                    type="number"
                                    min={0}
                                    value={draft.width}
                                    onChange={(e) => set({ width: e.target.value })}
                                    className={`${inputCls} font-mono`}
                                    style={inputStyle}
                                />
                            </Field>
                            <Field label={t('cfg.message.height')}>
                                <input
                                    type="number"
                                    min={0}
                                    value={draft.height}
                                    onChange={(e) => set({ height: e.target.value })}
                                    className={`${inputCls} font-mono`}
                                    style={inputStyle}
                                />
                            </Field>
                            <Field label={t('cfg.message.transparency')}>
                                <input
                                    type="number"
                                    min={0}
                                    max={95}
                                    value={draft.transparency}
                                    onChange={(e) => set({ transparency: e.target.value })}
                                    className={`${inputCls} font-mono`}
                                    style={inputStyle}
                                />
                            </Field>
                        </div>
                        <Field label={t('cfg.message.priority')} hint={t('cfg.message.priorityHint')}>
                            <input
                                type="number"
                                min={0}
                                max={100}
                                value={draft.priority}
                                onChange={(e) => set({ priority: e.target.value })}
                                className={`${inputCls} font-mono`}
                                style={{ ...inputStyle, maxWidth: 160 }}
                            />
                        </Field>
                        <Field label={t('cfg.message.id')} hint={t('cfg.message.idHint')}>
                            <input
                                value={draft.id}
                                onChange={(e) => set({ id: e.target.value })}
                                placeholder={t('cfg.message.idPh')}
                                className={inputCls}
                                style={inputStyle}
                            />
                        </Field>
                        <Field label={t('cfg.message.ackDp')}>
                            <DpField value={draft.ackDp} onChange={(v) => set({ ackDp: v })} />
                        </Field>
                        {draft.ackDp && (
                            <Field label={t('cfg.message.ackValue')} hint={t('cfg.message.ackValueHint')}>
                                <input
                                    value={draft.ackValue}
                                    onChange={(e) => set({ ackValue: e.target.value })}
                                    placeholder="true"
                                    className={inputCls}
                                    style={inputStyle}
                                />
                            </Field>
                        )}
                    </div>
                </details>

                <details>
                    <summary className="text-[11px] cursor-pointer select-none" style={labelStyle}>
                        {t('cfg.message.actions', { n: draft.actions.length })}
                    </summary>
                    <div className="flex flex-col gap-3 pt-2">
                        {draft.actions.map((action, i) => (
                            <div
                                key={i}
                                className="rounded-lg p-2 flex flex-col gap-2"
                                style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                            >
                                <div className="flex items-center gap-2">
                                    <input
                                        value={action.label}
                                        onChange={(e) =>
                                            set({
                                                actions: draft.actions.map((a, j) =>
                                                    j === i ? { ...a, label: e.target.value } : a,
                                                ),
                                            })
                                        }
                                        placeholder={t('cfg.message.actionLabel')}
                                        className={inputCls}
                                        style={inputStyle}
                                    />
                                    <button
                                        onClick={() => set({ actions: draft.actions.filter((_, j) => j !== i) })}
                                        className="shrink-0 w-8 h-8 flex items-center justify-center rounded-lg hover:opacity-70"
                                        style={{ color: 'var(--text-secondary)' }}
                                        title={t('common.remove')}
                                    >
                                        <Trash2 size={13} />
                                    </button>
                                </div>
                                <DpField
                                    value={action.dp}
                                    onChange={(v) =>
                                        set({ actions: draft.actions.map((a, j) => (j === i ? { ...a, dp: v } : a)) })
                                    }
                                />
                                <div className="flex items-center gap-2">
                                    <input
                                        value={action.value}
                                        onChange={(e) =>
                                            set({
                                                actions: draft.actions.map((a, j) =>
                                                    j === i ? { ...a, value: e.target.value } : a,
                                                ),
                                            })
                                        }
                                        placeholder={t('cfg.message.actionValue')}
                                        className={inputCls}
                                        style={inputStyle}
                                    />
                                    <label className="flex items-center gap-1 text-[11px] shrink-0" style={labelStyle}>
                                        <input
                                            type="checkbox"
                                            checked={action.close}
                                            onChange={(e) =>
                                                set({
                                                    actions: draft.actions.map((a, j) =>
                                                        j === i ? { ...a, close: e.target.checked } : a,
                                                    ),
                                                })
                                            }
                                        />
                                        {t('cfg.message.actionCloses')}
                                    </label>
                                </div>
                            </div>
                        ))}
                        {draft.actions.length < 6 && (
                            <button
                                onClick={() =>
                                    set({ actions: [...draft.actions, { label: '', dp: '', value: '', close: true }] })
                                }
                                className="self-start flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg"
                                style={{
                                    background: 'var(--app-bg)',
                                    color: 'var(--text-secondary)',
                                    border: '1px solid var(--app-border)',
                                }}
                            >
                                <Plus size={12} /> {t('cfg.message.addButton')}
                            </button>
                        )}
                    </div>
                </details>

                <details>
                    <summary className="text-[11px] cursor-pointer select-none" style={labelStyle}>
                        {t('cfg.message.targets')}
                    </summary>
                    <div className="flex flex-col gap-3 pt-2">
                        <Field label={t('cfg.message.clients')} hint={t('cfg.message.clientsHint')}>
                            <input
                                value={draft.targetClients}
                                onChange={(e) => set({ targetClients: e.target.value })}
                                className={`${inputCls} font-mono`}
                                style={inputStyle}
                            />
                        </Field>
                        <Field label={t('wf.edit.layout')}>
                            <select
                                value={draft.targetLayout}
                                onChange={(e) => set({ targetLayout: e.target.value, targetTab: '' })}
                                className={inputCls}
                                style={inputStyle}
                            >
                                <option value="">{t('cfg.message.allLayouts')}</option>
                                {layouts.map((l) => (
                                    <option key={l.id} value={l.slug ?? l.id}>
                                        {l.name}
                                    </option>
                                ))}
                            </select>
                        </Field>
                        {draft.targetLayout && (
                            <Field label={t('cfg.message.tab')}>
                                <select
                                    value={draft.targetTab}
                                    onChange={(e) => set({ targetTab: e.target.value })}
                                    className={inputCls}
                                    style={inputStyle}
                                >
                                    <option value="">{t('cfg.message.allTabs')}</option>
                                    {tabsOfLayout.map(({ tab, sectionName }) => (
                                        <option key={tab.id} value={tab.slug ?? tab.id}>
                                            {sectionName} › {tab.name}
                                        </option>
                                    ))}
                                </select>
                            </Field>
                        )}
                    </div>
                </details>
            </div>

            {/* ── Live JSON ── */}
            <div className="flex flex-col gap-2 lg:sticky lg:top-4">
                <div className="flex items-center justify-between">
                    <span className="text-[11px]" style={labelStyle}>
                        {t('cfg.message.jsonFor')} <code>messages.send</code>
                    </span>
                    <button
                        onClick={copy}
                        className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg"
                        style={{
                            background: 'var(--app-bg)',
                            color: 'var(--text-secondary)',
                            border: '1px solid var(--app-border)',
                        }}
                    >
                        <Copy size={11} /> {copied ? t('cfg.message.copied') : t('common.copy')}
                    </button>
                </div>
                <pre
                    className="text-[11px] font-mono rounded-lg p-3 overflow-auto whitespace-pre"
                    style={{
                        background: 'var(--app-bg)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--app-border)',
                        maxHeight: 420,
                    }}
                >
                    {json}
                </pre>
                {actions}
            </div>
        </div>
    );
}
