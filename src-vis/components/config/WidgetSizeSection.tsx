import { useContext, useEffect, useState } from 'react';
import { ChevronDown, Minus, Plus } from 'lucide-react';
import type { WidgetConfig } from '../../types';
import { useT } from '../../i18n';
import { SECTION_TITLE_CLS } from './ConfigSection';
import { Unavailable } from './Unavailable';
import { GridResizeContext } from '../layout/GridResizeContext';
import { usesContentAutoHeight } from '../../utils/autoHeight';
import { mirrorFollowsSourceSize } from '../../utils/mirrorSource';

const inputStyle = {
    background: 'var(--app-bg)',
    color: 'var(--text-primary)',
    border: '1px solid var(--app-border)',
};

/** One number in grid cells: typed values apply on Enter / leaving the field, ± at once. */
function CellInput({
    label,
    value,
    min,
    max,
    onCommit,
    testId,
}: {
    label: string;
    value: number;
    min: number;
    max?: number;
    onCommit: (v: number) => void;
    testId: string;
}) {
    const [draft, setDraft] = useState(String(value));
    useEffect(() => setDraft(String(value)), [value]);
    const clamp = (v: number) => Math.max(min, max !== undefined ? Math.min(max, v) : v);
    const commit = (raw: string) => {
        const n = Math.round(Number(raw));
        if (!Number.isFinite(n) || raw.trim() === '') return setDraft(String(value));
        const v = clamp(n);
        setDraft(String(v));
        if (v !== value) onCommit(v);
    };
    const btn = 'w-7 h-7 flex items-center justify-center rounded-lg shrink-0 disabled:opacity-40';
    return (
        <div className="min-w-0">
            <label className="text-[11px] mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                {label}
            </label>
            <div className="flex items-center gap-1">
                <button
                    type="button"
                    className={btn}
                    style={inputStyle}
                    disabled={value <= min}
                    onClick={() => onCommit(clamp(value - 1))}
                    aria-label={`${label} −1`}
                >
                    <Minus size={12} />
                </button>
                <input
                    type="number"
                    data-aura-size={testId}
                    min={min}
                    max={max}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={(e) => commit(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') commit((e.target as HTMLInputElement).value);
                    }}
                    className="w-full min-w-0 text-xs rounded-lg px-2 py-1.5 text-center tabular-nums focus:outline-none"
                    style={inputStyle}
                />
                <button
                    type="button"
                    className={btn}
                    style={inputStyle}
                    disabled={max !== undefined && value >= max}
                    onClick={() => onCommit(clamp(value + 1))}
                    aria-label={`${label} +1`}
                >
                    <Plus size={12} />
                </button>
            </div>
        </div>
    );
}

/**
 * "Größe" in the widget edit dialog (#1086): width and height in grid cells, as an
 * alternative to the corner handle. Settings that derive the size themselves grey the
 * matching field out with their reason.
 */
export function WidgetSizeSection({ config }: { config: WidgetConfig }) {
    const t = useT();
    const grid = useContext(GridResizeContext);
    const item = grid?.item(config.id);
    const w = item?.w ?? config.gridPos.w;
    const h = item?.h ?? config.gridPos.h;

    // Both fields: no grid to size in, the size of another widget, or folded to its header.
    const allReason = !grid
        ? t('wf.edit.size.noGrid')
        : mirrorFollowsSourceSize(config)
          ? t('wf.edit.size.mirrorSource')
          : item?.isResizable === false
            ? t('wf.edit.size.collapsed')
            : undefined;
    // Height only: taken from the content, or otherwise derived and pinned by the grid.
    const heightReason = allReason
        ? undefined
        : usesContentAutoHeight(config)
          ? t('wf.edit.size.autoHeight')
          : item?.maxH !== undefined && item.maxH === item.minH
            ? t('wf.edit.size.derivedHeight')
            : undefined;
    const minH = Math.max(1, item?.minH ?? 1);

    // The field the user did not touch keeps its STORED value: the drawn one can be derived
    // (content height, a group's hug) and must not be written back as the designed size.
    const apply = (nw: number, nh: number) => grid?.resize(config.id, nw, nh);
    const setW = (v: number) => apply(v, config.gridPos.h);
    const setH = (v: number) => apply(config.gridPos.w, v);

    return (
        // A general block like "Darstellung" and "Erweitert" — every widget has a size —
        // not one of the type's own sections.
        <details
            className="group rounded-lg px-3 py-3"
            data-aura-size-section=""
            style={{
                background: 'color-mix(in srgb, var(--accent-yellow, #eab308) 7%, var(--app-bg))',
                border: '1px solid color-mix(in srgb, var(--accent-yellow, #eab308) 26%, var(--app-border))',
            }}
        >
            <summary className="flex items-center justify-between cursor-pointer list-none select-none">
                <span className="flex items-baseline gap-1.5 min-w-0">
                    <span className={SECTION_TITLE_CLS} style={{ color: 'var(--text-secondary)' }}>
                        {t('wf.edit.size.title')}
                    </span>
                    <span
                        className="text-[10px] tabular-nums"
                        data-aura-size-summary=""
                        style={{ color: 'var(--text-secondary)', opacity: 0.6 }}
                    >
                        {w} × {h}
                    </span>
                </span>
                <ChevronDown
                    size={13}
                    className="transition-transform group-open:rotate-180"
                    style={{ color: 'var(--text-secondary)' }}
                />
            </summary>
            <div className="mt-2.5">
                <Unavailable reason={allReason}>
                    <div className="grid grid-cols-2 gap-3">
                        <CellInput
                            label={t('wf.edit.size.width')}
                            testId="w"
                            value={w}
                            min={1}
                            max={grid?.cols}
                            onCommit={setW}
                        />
                        <Unavailable reason={heightReason}>
                            <CellInput
                                label={t('wf.edit.size.height')}
                                testId="h"
                                value={h}
                                min={minH}
                                onCommit={setH}
                            />
                        </Unavailable>
                    </div>
                    <p className="text-[10px] mt-1.5 leading-tight" style={{ color: 'var(--text-secondary)' }}>
                        {grid ? t('wf.edit.size.hint', { cols: grid.cols }) : null}
                    </p>
                </Unavailable>
            </div>
        </details>
    );
}
