import { useMemo } from 'react';
import type { WidgetConfig } from '../../types';
import { useDashboardStore } from '../../store/dashboardStore';
import { useGroupDefsStore } from '../../store/groupDefsStore';
import { deviceCardColor } from '../../utils/deviceCard';
import { useT } from '../../i18n';

/**
 * Every widget of the tabs and the group definitions.
 *
 * @yields {WidgetConfig} one widget at a time, tabs first
 */
function* allWidgets(
    layouts: ReturnType<typeof useDashboardStore.getState>['layouts'],
    defs: Record<string, WidgetConfig[]>,
): Generator<WidgetConfig> {
    for (const l of layouts)
        for (const sec of l.sections ?? []) for (const tab of sec.tabs ?? []) yield* tab.widgets ?? [];
    for (const list of Object.values(defs)) yield* list;
}

function sourceOf(w: WidgetConfig): string | undefined {
    if (w.type !== 'payback') return undefined;
    const s = (w.options as { sourceWidget?: unknown } | undefined)?.sourceWidget;
    return typeof s === 'string' && s.trim() ? s.trim() : undefined;
}

/**
 * Editor marker of an Amortisation set: the master (the tile whose details the others read
 * through `sourceWidget`) and its followers get the same coloured frame, and a badge says
 * which is which — like the linked Gerätekarten. Not drawn in the frontend.
 */
export function PaybackLinkMarker({ config }: { config: WidgetConfig }) {
    const t = useT();
    const sourceId = sourceOf(config);
    const layouts = useDashboardStore((s) => s.layouts);
    const defs = useGroupDefsStore((s) => s.defs);
    const { followers, source } = useMemo(() => {
        let followers = 0;
        let source: WidgetConfig | undefined;
        for (const w of allWidgets(layouts, defs)) {
            if (sourceOf(w) === config.id) followers++;
            if (sourceId && !source && w.id === sourceId) source = w;
        }
        return { followers, source };
    }, [layouts, defs, config.id, sourceId]);

    let text: string;
    let color: string;
    let role: 'master' | 'follower' | 'missing';
    if (sourceId) {
        if (!source || source.type !== 'payback') {
            text = t('payback.link.missing');
            color = 'var(--accent-orange, #f59e0b)';
            role = 'missing';
        } else {
            text = t('payback.link.follower', { title: source.title || t('payback.link.untitled') });
            color = deviceCardColor(sourceId);
            role = 'follower';
        }
    } else if (followers > 0) {
        text = followers === 1 ? t('payback.link.masterOne') : t('payback.link.master', { count: followers });
        color = deviceCardColor(config.id);
        role = 'master';
    } else {
        return null;
    }

    return (
        <>
            <div
                className="aura-payback-link absolute inset-0 z-10 pointer-events-none"
                style={{
                    border: `2px ${role === 'master' ? 'solid' : 'dashed'} ${color}`,
                    borderRadius: 'var(--widget-radius)',
                }}
                data-aura-payback-link={role}
            />
            <div
                className="aura-payback-badge nodrag absolute top-0 left-3 -translate-y-1/2 z-20 leading-none px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap pointer-events-none max-w-[calc(100%-1.5rem)] truncate"
                style={{ background: color, color: '#fff' }}
                title={text}
                data-aura-payback-badge={role}
            >
                {text}
            </div>
        </>
    );
}
