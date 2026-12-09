/**
 * Runtime side of ioBroker web components: which components the installed
 * adapters offer (their manifests only - no code of a component runs for that),
 * and the one socket bridge every webcomponent widget hands to its element.
 *
 * Adapters list their components in `common.webComponents`; the files lie in the
 * adapter's admin folder, served as `<base>/adapter/<adapter>/`. Aura's own server
 * answers `/adapter/…` from the file storage and `/lib/esm/react-*.js` itself, and
 * behind the web adapter extension (`/aura/`) web serves both, so
 * `getWebComponentSources(…, document.baseURI)` finds them either way.
 *
 * Manifest and module URLs carry the adapter version, so after an update the next
 * page load fetches the new files instead of cached ones.
 */
import { useCallback, useEffect, useState } from 'react';
import {
    getWebComponentSources,
    loadWebComponents,
    type LoadedWebComponent,
    type WebComponentSocket,
} from '@iobroker/web-components';
import {
    getDisconnectedSince,
    getObjectDirect,
    getObjectViewDirect,
    getSocket,
    getStateDirect,
    onDisconnectedSinceChange,
    sendToDirect,
    setStateDirectAsync,
    subscribeObjectDirect,
    subscribeStateDirect,
} from '../hooks/useIoBroker';
import {
    createWebComponentSocket,
    mergeCatalog,
    objectIdOfRow,
    versionedModule,
    versionedSources,
    type HostState,
    type RepoWebComponent,
} from './webComponentHost';
import { NS } from './namespace';
import { setWebComponentCaps } from './webComponentCaps';

let catalog: Promise<LoadedWebComponent[]> | null = null;
const catalogListeners = new Set<() => void>();
// What the last read gave - a read again is merged into it (mergeCatalog).
let catalogLoaded: LoadedWebComponent[] = [];

/** A short catalog (none or not every component) is read again after this long ... */
export const SHORT_CATALOG_RETRY_MS = 10_000;
/** ... at most this often in a row - a system without components stays short for good */
export const SHORT_CATALOG_MAX_RETRIES = 6;
let shortRetries = 0;
let shortRetryTimer: ReturnType<typeof setTimeout> | null = null;

async function readCatalog(): Promise<{ list: LoadedWebComponent[]; complete: boolean }> {
    const view = await getObjectViewDirect('instance', 'system.adapter.', 'system.adapter.\u9999');
    const instances = (view.rows ?? [])
        .map((row) => row.value as unknown as { _id: string; common?: { version?: string; webComponents?: unknown } })
        .filter((obj) => obj && Array.isArray(obj.common?.webComponents) && obj.common.webComponents.length)
        .map((obj) => ({ _id: obj._id, common: obj.common ?? {} }));
    if (!instances.length) {
        catalogLoaded = [];
        setWebComponentCaps([]);
        return { list: [], complete: false };
    }
    const sources = versionedSources(getWebComponentSources(instances, document.baseURI));
    const loaded = await loadWebComponents(sources, { log: console });
    catalogLoaded = mergeCatalog(loaded.map(versionedModule), catalogLoaded, (tag) => !!customElements.get(tag));
    setWebComponentCaps(catalogLoaded);
    return { list: catalogLoaded, complete: loaded.length >= sources.length };
}

/**
 * Read once more, a while after a short catalog: right after an ioBroker restart or
 * an adapter update the instances or the uploaded files may not all be there yet,
 * and such a list would otherwise stay until the page is reloaded. Only while
 * something shows the catalog, and only a few times in a row.
 */
function scheduleShortRetry(): void {
    if (shortRetryTimer || shortRetries >= SHORT_CATALOG_MAX_RETRIES) return;
    shortRetryTimer = setTimeout(() => {
        shortRetryTimer = null;
        if (!catalogListeners.size) return;
        shortRetries++;
        void loadWebComponentCatalog(true);
    }, SHORT_CATALOG_RETRY_MS);
}

/**
 * The components of all installed adapters, read once per page and shared. A
 * short result is read again later (scheduleShortRetry), and after a reconnect.
 *
 * @param force read again (after an adapter was installed or updated)
 */
export function loadWebComponentCatalog(force = false): Promise<LoadedWebComponent[]> {
    if (!catalog || force) {
        catalog = readCatalog().then(
            ({ list, complete }) => {
                if (complete) shortRetries = 0;
                else scheduleShortRetry();
                return list;
            },
            (e: unknown) => {
                console.warn('[webcomponent] reading the components failed:', e);
                catalog = null; // the next widget may try again
                scheduleShortRetry();
                return [];
            },
        );
        if (force) void catalog.then(() => catalogListeners.forEach((fn) => fn()));
    }
    return catalog;
}

// After a reconnect (ioBroker restarted, an adapter was updated) the catalog read
// before may be stale or short: read it again once - if anything had read it.
let wasConnected = false;
let wasOffline = getDisconnectedSince() !== null;
onDisconnectedSinceChange(() => {
    const offline = getDisconnectedSince() !== null;
    if (wasOffline && !offline) {
        if (wasConnected && catalog) {
            shortRetries = 0;
            void loadWebComponentCatalog(true);
        }
        wasConnected = true;
    }
    wasOffline = offline;
});

let repoCatalog: Promise<RepoWebComponent[]> | null = null;

/**
 * The components of adapters that are not installed, from the short forms in the
 * active repositories - asked from Aura's backend (`webComponentsRepo`) once per
 * page. Without an answer (older backend, no repository) the list is empty and the
 * next caller asks again.
 */
export function loadRepoWebComponents(): Promise<RepoWebComponent[]> {
    if (!repoCatalog) {
        repoCatalog = sendToDirect(NS, 'webComponentsRepo', {}, 15_000).then(
            (answer) => {
                const list = (answer as { components?: unknown } | null)?.components;
                if (!Array.isArray(list)) {
                    repoCatalog = null;
                    return [];
                }
                return list.filter(
                    (c): c is RepoWebComponent =>
                        !!c && typeof c === 'object' && typeof c.tag === 'string' && typeof c.adapter === 'string',
                );
            },
            (e: unknown) => {
                console.warn('[webcomponent] reading the components of the repository failed:', e);
                repoCatalog = null;
                return [];
            },
        );
    }
    return repoCatalog;
}

/**
 * React access to the repository's components: empty until they are read
 *
 * @param enabled ask only when needed (a widget only for a missing component)
 */
export function useRepoWebComponents(enabled = true): RepoWebComponent[] {
    const [list, setList] = useState<RepoWebComponent[]>([]);
    useEffect(() => {
        if (!enabled) return;
        let alive = true;
        void loadRepoWebComponents().then((l) => alive && setList(l));
        return () => {
            alive = false;
        };
    }, [enabled]);
    return list;
}

/** The component of a widget: by tag, the adapter only as a tie-breaker */
export function findWebComponent(
    components: LoadedWebComponent[],
    tag: unknown,
    adapter?: unknown,
): LoadedWebComponent | undefined {
    if (typeof tag !== 'string' || !tag) return undefined;
    const withTag = components.filter((c) => c.manifest.tag === tag);
    return withTag.find((c) => c.adapter === adapter) ?? withTag[0];
}

/** React access to the catalog: `components` stays empty until it is read */
export function useWebComponentCatalog(): {
    components: LoadedWebComponent[];
    loading: boolean;
    reload: () => void;
} {
    const [components, setComponents] = useState<LoadedWebComponent[]>([]);
    const [loading, setLoading] = useState(true);
    const [epoch, setEpoch] = useState(0);

    useEffect(() => {
        const bump = (): void => setEpoch((n) => n + 1);
        catalogListeners.add(bump);
        return () => {
            catalogListeners.delete(bump);
        };
    }, []);

    useEffect(() => {
        let alive = true;
        setLoading(true);
        void loadWebComponentCatalog().then((list) => {
            if (!alive) return;
            setComponents(list);
            setLoading(false);
        });
        return () => {
            alive = false;
        };
    }, [epoch]);

    const reload = useCallback(() => {
        void loadWebComponentCatalog(true);
    }, []);

    return { components, loading, reload };
}

const socketBridges = new Map<string, Promise<WebComponentSocket>>();

/**
 * The `socket` property for every element: Aura's socket in the shape of a socket-client `Connection`.
 * Its `systemLang` is the language of Aura's frontend, not the one in `system.config`: a component
 * translates into `systemLang` (`this.text()`), and it has to speak the language of the page around it
 * - ioBroker on French, Aura on English showed English widgets beside German or French components.
 * One bridge per language; a language switch hands every element a new socket, and it draws again.
 *
 * @param lang language of the frontend
 */
export function getWebComponentSocket(lang: string): Promise<WebComponentSocket> {
    let socketBridge = socketBridges.get(lang);
    if (!socketBridge) {
        socketBridge = Promise.resolve(
            createWebComponentSocket(
                {
                    subscribeState: (id, cb) =>
                        subscribeStateDirect(id, (state, stateId) => cb(state as unknown as HostState, stateId)),
                    getState: async (id) => (await getStateDirect(id)) as unknown as HostState | null,
                    setState: (id, val, ack) =>
                        setStateDirectAsync(
                            id,
                            (val !== null && typeof val === 'object' ? JSON.stringify(val) : val) as
                                | boolean
                                | number
                                | string,
                            ack,
                        ),
                    // past the session cache: a component's own objects (flow's diagrams) change while
                    // the page is open, and a fresh element must not start from an outdated one (#946)
                    getObject: (id) => getObjectDirect(id, { skipCache: true }),
                    subscribeObject: (id, cb) => subscribeObjectDirect(id, cb),
                    getHistory: (id, options) =>
                        new Promise((resolve, reject) => {
                            getSocket().emit('getHistory', id, options, (err: unknown, result: unknown) =>
                                err
                                    ? reject(err instanceof Error ? err : new Error(String(err)))
                                    : resolve(result ?? []),
                            );
                        }),
                    getObjectView: async (type, start, end) => {
                        const view = await getObjectViewDirect(
                            type as Parameters<typeof getObjectViewDirect>[0],
                            start,
                            end,
                        );
                        const out: Record<string, unknown> = {};
                        // by the object's own ID: the `config` view keys its rows by name
                        for (const row of view.rows ?? []) out[objectIdOfRow(row)] = row.value;
                        return out;
                    },
                    sendTo: async (instance, command, data) => {
                        const result = await sendToDirect(instance, command, data);
                        if (result && typeof result === 'object' && '__timeout' in result) {
                            throw new Error(`sendTo ${instance} "${command}": no answer`);
                        }
                        return result;
                    },
                },
                lang,
            ),
        );
        socketBridges.set(lang, socketBridge);
    }
    return socketBridge;
}
