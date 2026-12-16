/**
 * Schaltzentrale (#1096): timers and countdowns created in the automation widget
 * ("allowAdd"), without a widget on a tab. Stored in `config.automations`
 * (lib/automationConfig.js) as `{ items: WidgetConfig[] }` — like widgets, so the
 * timer and countdown widgets edit and publish them exactly as on a tab.
 */
import { getStateDirect, setStateDirectAsync } from '../hooks/useIoBroker';
import type { WidgetConfig } from '../types';
import { NS } from './namespace';

export const FREE_ITEMS_STATE = `${NS}.config.automations`;

export type FreeItemType = 'timer' | 'countdown';

/** Same rules as lib/automationConfig.js parseAutomationConfig. */
export function parseFreeItems(raw: unknown): WidgetConfig[] {
    let v: unknown = raw;
    if (typeof v === 'string') {
        try {
            v = v.trim() ? JSON.parse(v) : {};
        } catch {
            v = {};
        }
    }
    const o = (v && typeof v === 'object' ? v : {}) as { items?: unknown };
    const ids = new Set<string>();
    const items: WidgetConfig[] = [];
    for (const w of Array.isArray(o.items) ? (o.items as WidgetConfig[]) : []) {
        if (!w || (w.type !== 'timer' && w.type !== 'countdown') || typeof w.id !== 'string' || ids.has(w.id)) continue;
        ids.add(w.id);
        items.push(w);
    }
    return items;
}

export function newFreeItem(type: FreeItemType, title: string): WidgetConfig {
    const seg =
        typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    return {
        id: `free-${seg}`,
        type,
        title,
        datapoint: '',
        gridPos: { x: 0, y: 0, w: 8, h: 8 },
        options: {},
    } as WidgetConfig;
}

export async function readFreeItems(): Promise<WidgetConfig[]> {
    const st = await getStateDirect(FREE_ITEMS_STATE);
    return parseFreeItems(st?.val);
}

/**
 * Read-modify-write of one item: `next` replaces the item with its id (or is appended),
 * `null` removes it. Reads the state first, so two devices editing different items
 * do not overwrite each other.
 */
export async function writeFreeItem(id: string, next: WidgetConfig | null): Promise<void> {
    const items = await readFreeItems();
    const at = items.findIndex((w) => w.id === id);
    if (next) {
        if (at >= 0) items[at] = next;
        else items.push(next);
    } else if (at >= 0) items.splice(at, 1);
    else return;
    await setStateDirectAsync(FREE_ITEMS_STATE, JSON.stringify({ items }), true);
}
