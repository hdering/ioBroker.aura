import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WidgetConfig } from '../../types';
import { useEffectiveSettings } from '../../hooks/useEffectiveSettings';
import { useActiveLayoutId } from '../../contexts/ActiveLayoutContext';
import { useGroupDefsStore } from '../../store/groupDefsStore';
import { withSuppressedDirty } from '../../store/persistManager';
import { hostsGroupDef } from '../../utils/groupTypes';
import { WidgetFrame } from '../layout/WidgetFrame';

/**
 * Live preview of what the device assistant would insert (#1098): the real widget with the
 * device's live values, redrawn on every tick, placement and mode change. Not clickable —
 * a click in here must not switch the device.
 *
 * A group reads its children from groupDefsStore, so the preview puts them there under ids
 * of its own and takes them out again; neither counts as an edit (withSuppressedDirty), and
 * an orphan left behind would be dropped by the pre-save tidy anyway.
 */

const DEFAULT_GAP = 10;
/** Room around the widget: corner badges stick out over its edge. */
const PAD = 12;
const NOOP = () => {};
const PREFIX = 'device-assist-preview-';
let previewSeq = 0;

/** A group def the preview put into the store: not part of the dashboard. */
export const isPreviewDefId = (id: string) => id.startsWith(PREFIX);

export function DeviceAssistPreview({
    built,
    maxHeight,
}: {
    /** buildDeviceInsert's result, ids still the placeholders. */
    built: { widget: WidgetConfig; groupDefs: Record<string, WidgetConfig[]> } | null;
    /** Tallest the preview may get; larger widgets are scaled down. */
    maxHeight: number;
}) {
    const settings = useEffectiveSettings(useActiveLayoutId());
    const rowH = settings.gridRowHeight ?? 60;
    const colW = settings.gridSnapX ?? settings.gridRowHeight ?? 60;
    const gap = settings.gridGap ?? DEFAULT_GAP;

    // Own ids per mounted preview, stable across redraws: the frame keeps its state, and two
    // previews (StrictMode) do not share a def.
    const [prefix] = useState(() => `${PREFIX}${++previewSeq}`);
    // By content, not by identity: the dialog builds a fresh object on every render, and a
    // new def in the store renders the dialog again — that must not go round in a circle.
    const key = built ? JSON.stringify(built) : '';
    const config = useMemo(() => {
        if (!built) return null;
        const defIds: Record<string, string> = {};
        Object.keys(built.groupDefs).forEach((id, i) => (defIds[id] = `${prefix}-def-${i}`));
        const remap = (w: WidgetConfig, id: string): WidgetConfig =>
            hostsGroupDef(w)
                ? { ...w, id, options: { ...w.options, defId: defIds[w.options.defId as string] } }
                : { ...w, id };
        const defs: Record<string, WidgetConfig[]> = {};
        for (const [id, children] of Object.entries(built.groupDefs))
            defs[defIds[id]] = children.map((c, i) => remap(c, `${prefix}-${id}-${i}`));
        return { widget: remap(built.widget, prefix), defs };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, prefix]);

    useEffect(() => {
        if (!config) return;
        const ids = Object.keys(config.defs);
        withSuppressedDirty(() => {
            const { setDef } = useGroupDefsStore.getState();
            for (const id of ids) setDef(id, config.defs[id]);
        });
        return () => {
            withSuppressedDirty(() => {
                const { removeDef } = useGroupDefsStore.getState();
                for (const id of ids) removeDef(id);
            });
        };
    }, [config]);

    // Scaled to the room it has: the natural size of the grid cells, shrunk to fit.
    const [avail, setAvail] = useState(0);
    const roRef = useRef<ResizeObserver | null>(null);
    const boxRef = useCallback((el: HTMLDivElement | null) => {
        roRef.current?.disconnect();
        roRef.current = null;
        if (!el) return;
        setAvail(el.clientWidth);
        const ro = new ResizeObserver(([e]) => setAvail(Math.floor(e.contentRect.width)));
        ro.observe(el);
        roRef.current = ro;
    }, []);
    // `inert`: no click, no focus, no keyboard in the preview (React 18 has no prop for it).
    const inertRef = useCallback((el: HTMLDivElement | null) => el?.setAttribute('inert', ''), []);

    if (!config) return <div ref={boxRef} />;
    const { w, h } = config.widget.gridPos;
    const width = w * colW + (w - 1) * gap + 2 * PAD;
    const height = h * rowH + (h - 1) * gap + 2 * PAD;
    const scale = avail > 0 ? Math.min(1, avail / width, maxHeight / height) : 1;

    return (
        <div ref={boxRef} data-aura-device-preview={config.widget.type} style={{ width: '100%' }}>
            <div style={{ width: width * scale, height: height * scale, overflow: 'hidden' }}>
                <div
                    ref={inertRef}
                    aria-hidden
                    style={{
                        width,
                        height,
                        padding: PAD,
                        boxSizing: 'border-box',
                        transform: scale < 1 ? `scale(${scale})` : undefined,
                        transformOrigin: 'top left',
                        pointerEvents: 'none',
                        userSelect: 'none',
                    }}
                >
                    <WidgetFrame config={config.widget} editMode={false} onRemove={NOOP} onConfigChange={NOOP} />
                </div>
            </div>
        </div>
    );
}
