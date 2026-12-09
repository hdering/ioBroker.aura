import { ElementConditionEditor, ROW_TARGETS } from '../ElementConditionEditor';
import { dpVarMap, subAll } from '../../../utils/popupPlaceholders';
import { OWN_DP_TOKEN } from '../../../utils/conditionEval';
import type { ElementConditionRule } from '../../../types';
import { useT } from '../../../i18n';

/** A translation whose `<b>…</b>` / `<code>…</code>` parts become elements. */
function rich(text: string): React.ReactNode {
    const parts = text.split(/<(b|code)>(.*?)<\/\1>/);
    const out: React.ReactNode[] = [];
    for (let i = 0; i < parts.length; i += 3) {
        if (parts[i]) out.push(parts[i]);
        if (i + 2 < parts.length) {
            out.push(
                parts[i + 1] === 'b' ? <strong key={i}>{parts[i + 2]}</strong> : <code key={i}>{parts[i + 2]}</code>,
            );
        }
    }
    return out;
}

/**
 * List-wide row conditions — the tab behind "Datenpunkte verwalten" (issue #572).
 *
 * The rules here apply to EVERY row. That is the only usable shape for the dynamic
 * list, whose rows come from a filter: nobody configures 40 discovered thermostats
 * one by one. The clause datapoint may therefore carry the same placeholders the
 * second line's template uses, resolved against each row's own datapoint.
 */
export function RowConditionsPanel({
    rules,
    sampleDp,
    onChange,
}: {
    rules?: ElementConditionRule[];
    /** A representative entry id, used to show what the placeholders resolve to. */
    sampleDp?: string;
    onChange: (next: ElementConditionRule[]) => void;
}) {
    const t = useT();
    const map = sampleDp ? dpVarMap(sampleDp) : {};
    const example = sampleDp ? subAll('{{parent}}.UNREACH', map) : '';

    return (
        <div className="space-y-2">
            <div
                className="rounded-lg px-3 py-2 text-[10px] leading-relaxed space-y-1"
                style={{ background: 'var(--app-surface)', color: 'var(--text-secondary)' }}
            >
                <p>{rich(t('cfg.list.rowCond.intro'))}</p>
                <p>{rich(t('cfg.list.rowCond.placeholders'))}</p>
                {example && (
                    <p>
                        {t('cfg.list.rowCond.example')} <code>{'{{parent}}.UNREACH'}</code> → <code>{example}</code>
                    </p>
                )}
            </div>
            <ElementConditionEditor
                rules={rules ?? []}
                onChange={onChange}
                targets={ROW_TARGETS}
                allowIconSize
                allowNotify
                sampleDp={sampleDp}
                ownHint={`${OWN_DP_TOKEN}${t('cfg.list.rowCond.ownHint')}`}
                intro={t('cfg.list.rowCond.empty')}
            />
        </div>
    );
}
