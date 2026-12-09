import { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, Database, Plus, Trash2, TriangleAlert } from 'lucide-react';
import {
    CATEGORY_ORDER,
    ROW_ACTION_PRESETS,
    rowActionPresets,
    type CategoryKey,
    type StatusRowAction,
} from '../../utils/statusOverview';
import { useT, type TranslationKey } from '../../i18n';
import { DatapointPicker } from './DatapointPicker';

const inputCls = 'w-full text-xs rounded-lg px-2.5 py-2 focus:outline-none';
const inputStyle: React.CSSProperties = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};
const labelCls = 'text-[11px] mb-1 block';
const labelStyle: React.CSSProperties = { color: 'var(--text-secondary)' };

/** Example targets of the presets: still there = not adjusted yet. */
const EXAMPLE_TARGETS = new Set(ROW_ACTION_PRESETS.filter((p) => p.needsDp).map((p) => p.action.targetDp));

const CAT_LABEL: Record<CategoryKey, TranslationKey> = {
    alarm: 'statusOverview.cat.alarm',
    window: 'statusOverview.cat.window',
    unreach: 'statusOverview.cat.unreach',
    battery: 'statusOverview.cat.battery',
    light: 'statusOverview.cat.light',
    update: 'statusOverview.cat.update',
};

/** Turns `<code>…</code>` in a translation into code elements. */
function withCode(text: string): React.ReactNode {
    return text.split(/<code>(.*?)<\/code>/).map((part, i) => (i % 2 === 1 ? <code key={i}>{part}</code> : part));
}

/**
 * Editor for the Statusübersicht's row buttons (option `rowActions`). Lives in a
 * ConfigModal: each action has five fields, which would push the rest of the
 * options panel out of sight.
 */
export function StatusRowActionsEditor({
    actions,
    onChange,
}: {
    actions: StatusRowAction[];
    onChange: (next: StatusRowAction[] | undefined) => void;
}) {
    const t = useT();
    const [pickFor, setPickFor] = useState<number | null>(null);
    // Existing buttons start folded (one line each), so what follows - "Klick auf Zeile" -
    // stays in sight. A button added in this session opens, it needs filling in.
    const [open, setOpen] = useState<Set<number>>(() => new Set());
    const toggleOpen = (i: number) =>
        setOpen((cur) => {
            const next = new Set(cur);
            if (next.has(i)) next.delete(i);
            else next.add(i);
            return next;
        });
    const add = (a: StatusRowAction) => {
        setOpen((cur) => new Set(cur).add(actions.length));
        onChange([...actions, a]);
    };
    const update = (i: number, patch: Partial<StatusRowAction>) =>
        onChange(actions.map((a, j) => (j === i ? { ...a, ...patch } : a)));
    const remove = (i: number) => {
        // Indices behind the removed one move up by one.
        setOpen((cur) => new Set([...cur].filter((j) => j !== i).map((j) => (j > i ? j - 1 : j))));
        const next = actions.filter((_, j) => j !== i);
        onChange(next.length ? next : undefined);
    };
    const move = (i: number, d: -1 | 1) => {
        const j = i + d;
        if (j < 0 || j >= actions.length) return;
        const next = [...actions];
        [next[i], next[j]] = [next[j], next[i]];
        setOpen((cur) => new Set([...cur].map((k) => (k === i ? j : k === j ? i : k))));
        onChange(next);
    };
    const toggleCat = (i: number, cat: CategoryKey) => {
        const cur = actions[i].categories ?? [];
        const next = cur.includes(cat) ? cur.filter((c) => c !== cat) : [...cur, cat];
        update(i, { categories: next.length ? next : undefined });
    };

    return (
        <div className="space-y-3">
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {withCode(t('cfg.statusOverview.actions.intro'))}
            </p>
            <div className="space-y-1.5" data-row-action-presets="">
                <span className={labelCls} style={labelStyle}>
                    {t('cfg.statusOverview.actions.addPreset')}
                </span>
                <div className="flex flex-wrap gap-1.5">
                    {rowActionPresets(t).map((p) => {
                        const present = actions.some(
                            (a) => a.targetDp === p.action.targetDp && a.value === p.action.value,
                        );
                        return (
                            <button
                                key={p.key}
                                disabled={present}
                                title={present ? t('cfg.statusOverview.actions.presetPresent') : p.hint}
                                onClick={() => add({ ...p.action })}
                                className="inline-flex items-center gap-1 text-[11px] rounded-full px-2.5 py-1 hover:opacity-80 disabled:opacity-40"
                                style={{
                                    color: 'var(--text-primary)',
                                    border: '1px solid var(--app-border)',
                                }}
                            >
                                <Plus size={11} /> {p.title}
                            </button>
                        );
                    })}
                </div>
            </div>
            {actions.map((a, i) => {
                const isOpen = open.has(i);
                const unfinished = !a.label || !a.targetDp || EXAMPLE_TARGETS.has(a.targetDp);
                return (
                    <div
                        key={i}
                        className="rounded-lg p-2.5 space-y-2"
                        style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                        data-row-action={i}
                        data-open={isOpen ? '' : undefined}
                    >
                        <div className="flex items-center gap-2">
                            <button
                                onClick={() => toggleOpen(i)}
                                aria-expanded={isOpen}
                                data-row-action-toggle
                                className="p-1 -ml-1 rounded hover:opacity-80 shrink-0"
                                title={isOpen ? t('wf.collapse.collapse') : t('relocate.expand')}
                            >
                                <ChevronRight
                                    size={13}
                                    className="transition-transform"
                                    style={{
                                        color: 'var(--text-secondary)',
                                        transform: isOpen ? 'rotate(90deg)' : undefined,
                                    }}
                                />
                            </button>
                            {!isOpen ? (
                                <button
                                    onClick={() => toggleOpen(i)}
                                    className="flex-1 min-w-0 flex items-center gap-1.5 text-left text-xs py-1"
                                    data-row-action-summary
                                >
                                    <span
                                        className="font-semibold truncate shrink-0 max-w-[40%]"
                                        style={{ color: 'var(--text-primary)' }}
                                    >
                                        {a.label || t('cfg.statusOverview.actions.noLabel')}
                                    </span>
                                    <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                                        → {a.targetDp || '–'}
                                        {a.categories?.length
                                            ? ` · ${t('cfg.statusOverview.actions.onlyCats', { cats: a.categories.map((c) => t(CAT_LABEL[c])).join(', ') })}`
                                            : ''}
                                        {a.idPattern ? ` · ${a.idPattern}` : ''}
                                    </span>
                                    {unfinished && (
                                        <TriangleAlert
                                            size={12}
                                            className="shrink-0"
                                            style={{ color: 'var(--badge-warn, #f59e0b)' }}
                                            aria-label={t('cfg.statusOverview.actions.unfinished')}
                                        />
                                    )}
                                </button>
                            ) : (
                                <input
                                    type="text"
                                    value={a.label}
                                    onChange={(e) => update(i, { label: e.target.value })}
                                    placeholder={t('cfg.statusOverview.actions.labelPlaceholder')}
                                    className={inputCls}
                                    style={inputStyle}
                                    aria-label={t('cond.partLabel')}
                                />
                            )}
                            <button
                                onClick={() => move(i, -1)}
                                disabled={i === 0}
                                className="p-1 rounded hover:opacity-80 disabled:opacity-30"
                                title={t('common.moveUp')}
                            >
                                <ArrowUp size={13} style={{ color: 'var(--text-secondary)' }} />
                            </button>
                            <button
                                onClick={() => move(i, 1)}
                                disabled={i === actions.length - 1}
                                className="p-1 rounded hover:opacity-80 disabled:opacity-30"
                                title={t('common.moveDown')}
                            >
                                <ArrowDown size={13} style={{ color: 'var(--text-secondary)' }} />
                            </button>
                            <button
                                onClick={() => remove(i)}
                                className="p-1 rounded hover:opacity-80"
                                title={t('common.remove')}
                            >
                                <Trash2 size={13} style={{ color: 'var(--accent-red, #ef4444)' }} />
                            </button>
                        </div>
                        {isOpen && (
                            <>
                                <div>
                                    <label className={labelCls} style={labelStyle}>
                                        {t('countdown.cfg.targetDp')}
                                    </label>
                                    <div className="flex gap-1.5">
                                        <input
                                            type="text"
                                            value={a.targetDp}
                                            onChange={(e) => update(i, { targetDp: e.target.value })}
                                            placeholder="0_userdata.0.Batterien.Befehl"
                                            className={`${inputCls} font-mono`}
                                            style={inputStyle}
                                            aria-label={t('countdown.cfg.targetDp')}
                                        />
                                        <button
                                            onClick={() => setPickFor(i)}
                                            className="px-2 rounded-lg hover:opacity-80 shrink-0"
                                            style={inputStyle}
                                            title={t('dp.picker.title')}
                                        >
                                            <Database size={13} style={{ color: 'var(--text-secondary)' }} />
                                        </button>
                                    </div>
                                    {a.targetDp === '{id}' && (
                                        <p
                                            className="text-[10px] mt-1"
                                            style={{ color: 'var(--text-secondary)', opacity: 0.8 }}
                                        >
                                            {t('cfg.statusOverview.actions.idSelf')}
                                        </p>
                                    )}
                                    {EXAMPLE_TARGETS.has(a.targetDp) && (
                                        <p className="text-[10px] mt-1" style={{ color: 'var(--badge-warn, #f59e0b)' }}>
                                            {t('cfg.statusOverview.actions.exampleTarget')}
                                        </p>
                                    )}
                                </div>
                                <div>
                                    <label className={labelCls} style={labelStyle}>
                                        {t('cond.value')}
                                    </label>
                                    <input
                                        type="text"
                                        value={a.value}
                                        onChange={(e) => update(i, { value: e.target.value })}
                                        placeholder="gewechselt:{serial}"
                                        className={`${inputCls} font-mono`}
                                        style={inputStyle}
                                        aria-label={t('cond.value')}
                                    />
                                    <p
                                        className="text-[10px] mt-1"
                                        style={{ color: 'var(--text-secondary)', opacity: 0.8 }}
                                    >
                                        {t('cfg.statusOverview.actions.valueHint')}
                                    </p>
                                </div>
                                <div>
                                    <label className={labelCls} style={labelStyle}>
                                        {t('cfg.statusOverview.actions.onlyCatsLabel')}
                                    </label>
                                    <div className="flex flex-wrap gap-1">
                                        {CATEGORY_ORDER.map((cat) => {
                                            const on = a.categories?.includes(cat) ?? false;
                                            return (
                                                <button
                                                    key={cat}
                                                    onClick={() => toggleCat(i, cat)}
                                                    className="text-[11px] rounded-full px-2 py-0.5"
                                                    style={{
                                                        background: on ? 'var(--accent)' : 'transparent',
                                                        color: on ? '#fff' : 'var(--text-secondary)',
                                                        border: `1px solid ${on ? 'var(--accent)' : 'var(--app-border)'}`,
                                                    }}
                                                >
                                                    {t(CAT_LABEL[cat])}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                                <div>
                                    <label className={labelCls} style={labelStyle}>
                                        {t('cfg.statusOverview.actions.idPatternLabel')}
                                    </label>
                                    <input
                                        type="text"
                                        value={a.idPattern ?? ''}
                                        onChange={(e) => update(i, { idPattern: e.target.value || undefined })}
                                        placeholder="shelly."
                                        className={`${inputCls} font-mono`}
                                        style={inputStyle}
                                        aria-label={t('cfg.statusOverview.actions.idPatternAria')}
                                        data-row-action-idpattern
                                    />
                                </div>
                                <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={!!a.confirm}
                                        onChange={(e) => update(i, { confirm: e.target.checked || undefined })}
                                    />
                                    <span style={{ color: 'var(--text-primary)' }}>
                                        {t('cfg.statusOverview.actions.confirm')}
                                    </span>
                                </label>
                                {a.confirm && (
                                    <input
                                        type="text"
                                        value={a.confirmLabel ?? ''}
                                        onChange={(e) => update(i, { confirmLabel: e.target.value || undefined })}
                                        placeholder={t('statusOverview.confirm')}
                                        className={inputCls}
                                        style={inputStyle}
                                        aria-label={t('cfg.statusOverview.actions.confirmText')}
                                    />
                                )}
                            </>
                        )}
                    </div>
                );
            })}
            <button
                onClick={() => add({ label: '', targetDp: '', value: '' })}
                className="inline-flex items-center gap-1.5 text-xs rounded-lg px-2.5 py-2 hover:opacity-80"
                style={{ background: 'var(--accent)', color: '#fff' }}
            >
                <Plus size={13} /> {t('cfg.statusOverview.actions.add')}
            </button>
            {pickFor !== null && (
                <DatapointPicker
                    currentValue={actions[pickFor]?.targetDp ?? ''}
                    onSelect={(id) => {
                        update(pickFor, { targetDp: id });
                        setPickFor(null);
                    }}
                    onClose={() => setPickFor(null)}
                />
            )}
        </div>
    );
}
