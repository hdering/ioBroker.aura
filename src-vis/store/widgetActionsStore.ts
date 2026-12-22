/**
 * Actions a widget body offers to its header items — the status overview's "Alle aus"
 * button. Sibling of widgetValuesStore: the body registers a handler under its widget
 * id while it is mounted, the header button runs it. A folded widget has no body, so
 * nothing is registered then and the button stays away instead of doing nothing.
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

type Handler = () => void;

const handlers = new Map<string, Handler>();
const listeners = new Map<string, Set<() => void>>();
const keyOf = (widgetId: string, action: string) => `${widgetId}\u0000${action}`;

function notify(key: string) {
    listeners.get(key)?.forEach((l) => l());
}

function subscribe(key: string, listener: () => void): () => void {
    let set = listeners.get(key);
    if (!set) listeners.set(key, (set = new Set()));
    set.add(listener);
    return () => {
        set!.delete(listener);
        if (!set!.size) listeners.delete(key);
    };
}

/**
 * Offer `handler` as the widget's `action` while `enabled`. The handler may change on
 * every render — the registered entry calls the latest one, so listeners only hear
 * about the action coming and going.
 */
export function useProvideWidgetAction(
    widgetId: string | undefined,
    action: string,
    enabled: boolean,
    handler: Handler,
): void {
    const latest = useRef(handler);
    latest.current = handler;
    useEffect(() => {
        if (!widgetId || !enabled) return;
        const key = keyOf(widgetId, action);
        const entry: Handler = () => latest.current();
        handlers.set(key, entry);
        notify(key);
        return () => {
            if (handlers.get(key) === entry) {
                handlers.delete(key);
                notify(key);
            }
        };
    }, [widgetId, action, enabled]);
}

const noop = () => () => {};
const none = () => undefined;

/** The widget's handler for `action`, or undefined while none is offered. */
export function useWidgetAction(widgetId: string | undefined, action: string, active: boolean): Handler | undefined {
    const key = active && widgetId ? keyOf(widgetId, action) : '';
    const sub = useCallback((l: () => void) => (key ? subscribe(key, l) : noop()), [key]);
    const get = useCallback(() => (key ? handlers.get(key) : none()), [key]);
    return useSyncExternalStore(sub, get);
}
