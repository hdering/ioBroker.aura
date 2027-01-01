// ─────────────────────────────────────────────────────────────────────────────
// DEV-only screenshot harness
// ─────────────────────────────────────────────────────────────────────────────
// Exposes `window.__auraShot` so Playwright can render any widget in any state
// for the documentation screenshots — fully controlled and side-effect-free:
//
//   • Datapoint values are injected into the in-memory cache (no socket write,
//     so no real device is ever toggled). Use fictional IDs like `demo.switch`.
//   • The demo layout is pushed straight into the dashboard store with dirty
//     tracking suppressed and screenshotMode on, so nothing is ever persisted
//     back to the ioBroker instance the dev server proxies to.
//
// Stripped from production: only imported from main.tsx under import.meta.env.DEV.

import { __devSetUnfoldSections } from '../components/config/ConfigSection';
import { getInstanceByDom } from 'echarts';
import { iconLoaded } from '@iconify/react';
import { measureRenderedWidgets } from '../utils/renderReport';
import { readIconsOfflineFlag } from '../utils/iconifyLoader';
import {
    __devInjectObject,
    __devInjectState,
    __devSetHistoryGen,
    __devSetObjectView,
    __devSetSendTo,
    __devSetGetState,
    __devSimulateDisconnect,
    __devSimulateReconnect,
    __devSetWriteLog,
    __devSetBlockWrites,
    __devWrites,
    type DevWrite,
    getStateFromCache,
    isStateFresh,
    type HistoryAggregate,
    type HistoryEntry,
    type DevHistoryQuery,
} from '../hooks/useIoBroker';
import { useDashboardStore, type DashboardLayout } from '../store/dashboardStore';
import { useConfigStore, type FrontendSettings } from '../store/configStore';
import { useMcpReleaseStore } from '../store/mcpReleaseStore';
import { useGroupDefsStore } from '../store/groupDefsStore';
import {
    usePopupConfigStore,
    BUILTIN_TYPE_DEFAULTS,
    BUILTIN_VIEWS,
    type PopupTrigger,
    type PopupView,
} from '../store/popupConfigStore';
import { __devForceDpTriggers } from '../components/widgets/popup/DpPopupTriggers';
import { __devForceConditionRefresh, __devForceConditionNotify } from '../hooks/useConditionStyle';
import { __devForceHealthChecks } from '../hooks/healthChecks';
import { __devForceConnectionLost } from '../hooks/useConnectionLost';
import {
    useMessagesStore,
    __devForceMessages,
    __devSentMessages,
    __devClearSentMessages,
    applyMessageHistory,
    clearSessionHandled,
    type MessageScope,
} from '../store/messagesStore';
import { useThemeStore } from '../store/themeStore';
import {
    alignStackedSeries,
    areaOpacityFor,
    carriedValues,
    outlineWidthFor,
    stackShares,
    type StackableSeries,
    type StackDatum,
    type StackPoint,
} from '../utils/stackedSeries';
import { withSuppressedDirty, setScreenshotMode } from '../store/persistManager';
import { startEditHistory, stopEditHistory, undo, redo, historyEntries } from '../store/editHistory';
import { installUndoRedoShortcuts } from '../store/editHistorySetup';
import { NS } from '../utils/namespace';
import { attachTouchArrangeDom, useTouchArrangeStore } from '../hooks/useGridEditInteraction';
import type {
    AuraMessage,
    BackgroundImage,
    MessageSeverity,
    WidgetConfig,
    ioBrokerState,
    ObjectViewResult,
} from '../types';
import { offerSetupWizardIfFresh } from '../store/setupWizardStore';

type MockValue = boolean | number | string | null | Partial<ioBrokerState>;

function toState(v: MockValue): ioBrokerState {
    const now = Date.now();
    if (v !== null && typeof v === 'object') {
        return { val: null, ack: true, ts: now, lc: now, ...v };
    }
    return { val: v, ack: true, ts: now, lc: now };
}

export interface ShowWidgetsOptions {
    editMode?: boolean;
    /** Tab name shown in the editor tab bar (cosmetic). */
    tabName?: string;
    /** Grid cell pixel size — deterministic regardless of the instance defaults. */
    gridRowHeight?: number;
    gridSnapX?: number;
    gridGap?: number;
    /** Presentation settings the widget height depends on — a row grows with the
     *  font scale, the card chrome with the padding. The height metrics harness
     *  measures both, so aura_measure can follow the dashboard instead of
     *  reporting the numbers of a default installation. */
    fontScale?: number;
    widgetPadding?: number;
    /** Layout background image — gives the content container isolation: isolate,
     *  which used to trap the widget fullscreen overlay under the tab bar (#1114). */
    backgroundImage?: BackgroundImage;
}

const DEMO_LAYOUT_ID = 'screenshot-demo';
const DEMO_SECTION_ID = 'screenshot-section';
const DEMO_TAB_ID = 'screenshot-tab';

// Fabricate a smooth, deterministic history series centred on the datapoint's
// current cached value, so chart/echart widgets render a believable curve from
// injected state alone (no history adapter behind the dev proxy).
function genHistory(
    id: string,
    opts: { start: number; end: number; count?: number; returnNewestEntries?: boolean },
): HistoryEntry[] {
    if (opts.end <= opts.start) return [];
    const cur = getStateFromCache(id);
    const center = typeof cur?.val === 'number' ? cur.val : 50;
    const amp = Math.max(Math.abs(center) * 0.14, 2);
    let seed = 0;
    for (let i = 0; i < id.length; i++) seed = (seed * 31 + id.charCodeAt(i)) >>> 0;
    const phase = ((seed % 1000) / 1000) * Math.PI * 2;
    const n = 64;
    const span = Math.max(opts.end - opts.start, 1);
    const out: HistoryEntry[] = [];
    for (let i = 0; i <= n; i++) {
        const ts = Math.round(opts.start + (span * i) / n);
        const x = (i / n) * Math.PI * 4 + phase;
        const wobble = Math.sin(x) * amp + Math.sin(x * 2.7 + seed) * amp * 0.35 + Math.sin(x * 0.5) * amp * 0.4;
        out.push({ ts, val: Math.round((center + wobble) * 100) / 100 });
    }
    // Only callers that say which end they want get the `count` cap (see mockHistory).
    if (opts.returnNewestEntries !== undefined && opts.count && out.length > opts.count) {
        return opts.returnNewestEntries ? out.slice(-opts.count) : out.slice(0, opts.count);
    }
    return out;
}

// Stand in for what a history adapter does with `step` + `aggregate`: raw records are
// grouped into fixed windows and each window is reduced to one row — except `minmax`,
// which emits the window's extremes at their REAL timestamps, so a spike survives a
// coarse step. Emulated rather than skipped because the difference between the modes is
// exactly what the documentation screenshots are meant to show.
function aggregateRaw(
    raw: HistoryEntry[],
    start: number,
    step: number | undefined,
    aggregate: HistoryAggregate | undefined,
): HistoryEntry[] {
    if (!step || !aggregate || aggregate === 'none') return raw;
    // Adapters aggregate a boolean as 1/0; its raw rows stay true/false (issue #718).
    const nums = raw
        .map((e) => (typeof e.val === 'boolean' ? { ...e, val: e.val ? 1 : 0 } : e))
        .filter((e): e is { ts: number; val: number } => typeof e.val === 'number');
    const groups = new Map<number, { ts: number; val: number }[]>();
    for (const e of nums) {
        const key = Math.floor((e.ts - start) / step);
        const g = groups.get(key);
        if (g) g.push(e);
        else groups.set(key, [e]);
    }
    const out: HistoryEntry[] = [];
    for (const [key, g] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
        const mid = start + key * step + step / 2;
        const lo = g.reduce((a, b) => (b.val < a.val ? b : a));
        const hi = g.reduce((a, b) => (b.val > a.val ? b : a));
        if (aggregate === 'minmax') {
            // Both extremes with their own timestamps; a flat window contributes one row.
            out.push(lo);
            if (hi.ts !== lo.ts) out.push(hi);
        } else if (aggregate === 'min') out.push({ ts: mid, val: lo.val });
        else if (aggregate === 'max') out.push({ ts: mid, val: hi.val });
        else if (aggregate === 'first') out.push(g[0]);
        else if (aggregate === 'last') out.push(g[g.length - 1]);
        else if (aggregate === 'count') out.push({ ts: mid, val: g.length });
        else if (aggregate === 'total') out.push({ ts: mid, val: g.reduce((sum, e) => sum + e.val, 0) });
        else out.push({ ts: mid, val: g.reduce((sum, e) => sum + e.val, 0) / g.length });
    }
    return out.sort((a, b) => a.ts - b.ts);
}

let uninstallShortcuts: (() => void) | null = null;
let touchArrangeDetach: (() => void) | null = null;
const sendToLog: { target: string; command: string; payload: unknown }[] = [];

/**
 * Harness answers for the commands a widget asks the Aura adapter before it reads the
 * object DB itself. Without an adapter they would never answer, and a silent adapter is
 * retried, not replaced by the own search (utils/askAdapter) — null says "the adapter
 * does not do it here", so the widgets search the mocked object views as before. Only
 * once a test has mocked them: before that the real adapter answers (connected dev
 * server), and a search started earlier would go to the real socket, not the mock.
 */
const HARNESS_SENDTO_DEFAULTS = new Set(['statusDiscover', 'autolistSync']);
let objectViewMocked = false;

function harnessSendTo(byCommand: Record<string, unknown>) {
    return (target: string, command: string, payload: unknown) => {
        if (command in byCommand) {
            sendToLog.push({ target, command, payload });
            // A function answers per request (e.g. checkDps for whatever ids it is asked).
            const answer = byCommand[command];
            return typeof answer === 'function' ? (answer as (p: unknown) => unknown)(payload) : answer;
        }
        if (!HARNESS_SENDTO_DEFAULTS.has(command)) return undefined;
        return objectViewMocked ? null : undefined;
    };
}

function installScreenshotApi(): void {
    setScreenshotMode(true);
    __devSetSendTo(harnessSendTo({}));
    // Force the light frontend theme so all documentation screenshots share a
    // consistent look (the default frontend theme is dark).
    withSuppressedDirty(() => useThemeStore.getState().setTheme('light'));

    const api = {
        ready: true,

        /** Switch the frontend theme preset (e.g. 'light', 'dark'). */
        setTheme(id: string): void {
            withSuppressedDirty(() => useThemeStore.getState().setTheme(id));
        },

        /** Whether Iconify holds this icon in memory — how an offline-preload
         *  test (#290) proves an icon arrived that nothing has rendered. */
        iconLoaded(id: string): boolean {
            return iconLoaded(id);
        },

        /** The per-device "icons offline" flag the next boot will act on (#290). */
        iconsOfflineFlag(): boolean {
            return readIconsOfflineFlag();
        },

        /** Inject fabricated datapoint values: { 'demo.switch': true, 'demo.temp': { val: 21.5, unit: '°C' } } */
        mock(map: Record<string, MockValue>): void {
            for (const [id, v] of Object.entries(map)) {
                __devInjectState(id, toState(v));
            }
        },

        /** Replace the dashboard with a single transient tab holding the given widgets. */
        showWidgets(widgets: WidgetConfig[], opts: ShowWidgetsOptions = {}): void {
            const layout: DashboardLayout = {
                id: DEMO_LAYOUT_ID,
                name: 'Screenshot',
                slug: 'screenshot',
                activeSectionId: DEMO_SECTION_ID,
                ...(opts.backgroundImage ? { backgroundImage: opts.backgroundImage } : {}),
                settings: {
                    gridRowHeight: opts.gridRowHeight ?? 20,
                    gridSnapX: opts.gridSnapX ?? opts.gridRowHeight ?? 20,
                    gridGap: opts.gridGap ?? 10,
                    ...(opts.fontScale !== undefined ? { fontScale: opts.fontScale } : {}),
                    ...(opts.widgetPadding !== undefined ? { widgetPadding: opts.widgetPadding } : {}),
                },
                sections: [
                    {
                        id: DEMO_SECTION_ID,
                        name: 'Screenshot',
                        slug: 'screenshot',
                        activeTabId: DEMO_TAB_ID,
                        tabs: [
                            {
                                id: DEMO_TAB_ID,
                                name: opts.tabName ?? 'Demo',
                                slug: 'demo',
                                widgets,
                            },
                        ],
                    },
                ],
            };
            withSuppressedDirty(() => {
                useDashboardStore.setState({
                    layouts: [layout],
                    activeLayoutId: DEMO_LAYOUT_ID,
                    editMode: opts.editMode ?? false,
                });
            });
        },

        /** Patch the global frontend settings. The three navigation chromes — header,
         *  tab bar and section menu — read their extras from here (`headerItems`,
         *  `tabBar.items`, `layoutDrawerItems`), so this is how a menu test arranges
         *  what the bars show. */
        setFrontend(patch: Partial<FrontendSettings>): void {
            withSuppressedDirty(() => useConfigStore.getState().updateFrontend(patch));
        },

        /** A widget's current options, straight out of the store. The options panel writes
         *  nowhere else, so this is how a config-panel test reads back what it wrote. */
        widgetOptions(widgetId: string): Record<string, unknown> | null {
            for (const layout of useDashboardStore.getState().layouts)
                for (const section of layout.sections ?? [])
                    for (const tab of section.tabs ?? []) {
                        const found = (tab.widgets ?? []).find((w) => w.id === widgetId);
                        if (found) return (found.options ?? {}) as Record<string, unknown>;
                    }
            return null;
        },

        /** A widget's STORED gridPos, straight out of the layout store — not what RGL
         *  renders. A group with children renders at max(stored h, hug), so this is how
         *  a test tells a persisted stretch from the hug (#680). */
        widgetGridPos(widgetId: string): WidgetConfig['gridPos'] | null {
            for (const layout of useDashboardStore.getState().layouts)
                for (const section of layout.sections ?? [])
                    for (const tab of section.tabs ?? []) {
                        const found = (tab.widgets ?? []).find((w) => w.id === widgetId);
                        if (found) return found.gridPos;
                    }
            return null;
        },

        /** A widget's whole STORED config, for tests that check fields outside `options`
         *  (e.g. the flow fields tabletBandCols / mobileBandCols the order panel writes, #851). */
        widgetConfig(widgetId: string): WidgetConfig | null {
            for (const layout of useDashboardStore.getState().layouts)
                for (const section of layout.sections ?? [])
                    for (const tab of section.tabs ?? []) {
                        const found = (tab.widgets ?? []).find((w) => w.id === widgetId);
                        if (found) return JSON.parse(JSON.stringify(found)) as WidgetConfig;
                    }
            return null;
        },

        /** What the widgets of the open tab MEASURE right now — the same walk the
         *  frontend reports to the adapter (utils/renderReport.ts). Exposed so the
         *  measurement itself can be tested against a real layout instead of being
         *  trusted; in the live frontend nothing calls this. */
        rendered(kind: 'tab' | 'popup' = 'tab'): ReturnType<typeof measureRenderedWidgets> {
            return measureRenderedWidgets(document, kind);
        },

        setEditMode(on: boolean): void {
            withSuppressedDirty(() => useDashboardStore.setState({ editMode: on }));
        },

        /** Arrange mode on touch devices (#699) — what the editor toolbar switch does
         *  (store flag + root class + tap-to-select), without the admin page. */
        setTouchArrange(on: boolean): void {
            useTouchArrangeStore.getState().setArrange(on);
            touchArrangeDetach?.();
            touchArrangeDetach = on ? attachTouchArrangeDom() : null;
        },

        /** Seed a full multi-layout demo config (for admin-area screenshots). */
        seed(payload: { layouts: DashboardLayout[]; activeLayoutId?: string; editMode?: boolean }): void {
            withSuppressedDirty(() => {
                useDashboardStore.setState({
                    layouts: payload.layouts,
                    activeLayoutId: payload.activeLayoutId ?? payload.layouts[0]?.id,
                    editMode: payload.editMode ?? false,
                });
                // A seed stands in for the config load, which never runs offline —
                // the orphan check waits for exactly this flag (#788).
                if (!useGroupDefsStore.getState().hydrated) useGroupDefsStore.setState({ hydrated: true });
            });
            // … and so it is where a fresh installation is offered the start assistant
            // (only with `setupWizard` in the query, see offerSetupWizardIfFresh).
            offerSetupWizardIfFresh();
        },

        /** PIN state of one tab, as the editor holds it — what „PIN entfernen“ has
         *  to leave behind: no code, no stub marker, widgets intact. */
        tabPin(
            sectionId: string,
            tabId: string,
        ): {
            pin?: string;
            pinProtected?: boolean;
            pinHideLock?: boolean;
            pinShowMarkers?: boolean;
            pinFrom?: string;
            pinCode?: string;
            widgets: number;
        } {
            const tab = useDashboardStore
                .getState()
                .layouts.flatMap((l) => l.sections)
                .find((sec) => sec.id === sectionId)
                ?.tabs.find((t) => t.id === tabId);
            return {
                pin: tab?.pin,
                pinProtected: tab?.pinProtected,
                pinHideLock: tab?.pinHideLock,
                pinShowMarkers: tab?.pinShowMarkers,
                pinFrom: tab?.pinFrom,
                pinCode: tab?.pinCode,
                widgets: tab?.widgets.length ?? 0,
            };
        },

        /** „Über MCP bearbeitbar“ flipped for a view the vault does not know yet. */
        mcpPending(): Record<string, boolean> {
            return useMcpReleaseStore.getState().pending;
        },

        /** Populate group/panels children (they live in a separate RAM store, keyed
         *  by the widget's options.defId). */
        groupDefs(defs: Record<string, WidgetConfig[]>): void {
            withSuppressedDirty(() => useGroupDefsStore.setState({ defs, hydrated: true }));
        },

        /** Back to the state before the config load: no group children, not hydrated.
         *  Lets a test deliver them late, the way a real admin boot does (#788). */
        groupDefsPending(): void {
            withSuppressedDirty(() => useGroupDefsStore.setState({ defs: {}, hydrated: false }));
        },

        /** The STORED children of one group def — what an edit inside a group or a
         *  device card wrote back, placeholders and all (#743). */
        groupDefChildren(defId: string): WidgetConfig[] | null {
            return useGroupDefsStore.getState().defs[defId] ?? null;
        },

        /** Every stored group def id — tells a detached device card's fresh def apart. */
        groupDefIds(): string[] {
            return Object.keys(useGroupDefsStore.getState().defs);
        },

        /** Turn on fabricated history so chart/echart widgets render curves
         *  (pass false to restore the real getHistory path). */
        enableHistory(on = true): void {
            __devSetHistoryGen(on ? genHistory : null);
        },

        /** Serve an EXPLICIT raw series per datapoint instead of the wobble generator:
         *  { 'demo.0.pv.total': [[ts, val], …] }, sliced to the requested window and then
         *  bucketed the way the history adapter would for the requested step/aggregate.
         *  Needed for anything the generator can't shape — a monotonic counter above all,
         *  which is what the `delta` aggregation reads — and for showing what the
         *  aggregation itself does to a series. Unlisted ids fall back to the generator so
         *  a mixed dashboard still draws. `false` restores the real getHistory path.
         *
         *  `borderValues` turns on the edge rows every real adapter adds unless it is asked
         *  for `removeBorderValues`: the last reading BEFORE the window, stamped on the
         *  window's start, and folded into the first aggregation bucket on top of that. Off
         *  by default so the existing mocks keep serving exactly what they list (#685).
         *
         *  `slowSpanMs` + `slowDelayMs` answer every query whose window is longer than
         *  `slowSpanMs` only after `slowDelayMs` — a database that takes longer for three months
         *  than for a day, so an answer for the previous range arrives after the current one (#1013). */
        mockHistory(
            byId: Record<string, [number, HistoryEntry['val']][]> | false,
            opts: {
                borderValues?: boolean;
                ignoreNewest?: boolean;
                failAggregated?: string;
                slowSpanMs?: number;
                slowDelayMs?: number;
            } = {},
        ): void {
            if (byId === false) {
                __devSetHistoryGen(null);
                return;
            }
            const answer = (id: string, o: DevHistoryQuery): HistoryEntry[] => {
                // `failAggregated` plays an adapter that serves raw rows but refuses every bucketed
                // query of a listed id with this error — InfluxDB averaging a field that also holds
                // strings.
                if (opts.failAggregated && byId[id] && o.step && o.aggregate !== 'none')
                    throw new Error(opts.failAggregated);
                const points = byId[id];
                if (!points) return genHistory(id, o);
                let raw = points
                    .filter(([ts]) => ts >= o.start && ts <= o.end)
                    .map(([ts, val]): HistoryEntry => ({ ts, val }));
                // The `count` cap is only emulated for callers that state which end they want
                // (the history table) — the charts' mocks keep serving everything they list.
                // `ignoreNewest` plays an adapter that does not know `returnNewestEntries`.
                if (o.returnNewestEntries !== undefined && o.count && raw.length > o.count) {
                    raw = o.returnNewestEntries && !opts.ignoreNewest ? raw.slice(-o.count) : raw.slice(0, o.count);
                }
                if (!opts.borderValues || o.removeBorderValues) return aggregateRaw(raw, o.start, o.step, o.aggregate);
                const before = [...points].reverse().find(([ts]) => ts < o.start);
                if (!before) return aggregateRaw(raw, o.start, o.step, o.aggregate);
                const border: HistoryEntry = { ts: o.start, val: before[1] };
                return [border, ...aggregateRaw([border, ...raw], o.start, o.step, o.aggregate)];
            };
            __devSetHistoryGen((id, o) => {
                const rows = answer(id, o);
                if (!opts.slowSpanMs || o.end - o.start <= opts.slowSpanMs) return rows;
                return new Promise((resolve) => setTimeout(() => resolve(rows), opts.slowDelayMs ?? 1500));
            });
        },

        /** Seed whole objects: { 'demo.0.PV.Ertrag_Gesamt': { common: { custom: { 'history.0': { enabled: true } } } } }.
         *  Editor fields derived from the object — the history adapters detected in
         *  `common.custom` above all — then show what a real, logged datapoint would show. */
        mockObject(byId: Record<string, unknown>): void {
            for (const [id, obj] of Object.entries(byId)) {
                __devInjectObject(id, obj as Parameters<typeof __devInjectObject>[1]);
            }
        },

        /** Stub getObjectView per object type: { instance: [{id,value}], script: [...] }.
         *  Unlisted types resolve empty so nothing real leaks into the demo. */
        mockObjectView(byType: Record<string, { id: string; value: unknown }[]>): void {
            objectViewMocked = true;
            __devSetObjectView((type) => ({ rows: byType[type] ?? [] }) as unknown as ObjectViewResult);
        },

        /** Stub sendTo responses keyed by command, e.g. { getRecentLogs: {...} }.
         *  Unlisted commands fall through to the real socket (statusDiscover and
         *  autolistSync: see HARNESS_SENDTO_DEFAULTS). Answered calls
         *  are logged for sendToCalls(). */
        mockSendTo(byCommand: Record<string, unknown>): void {
            __devSetSendTo(harnessSendTo(byCommand));
        },

        /** The sendTo calls mockSendTo answered, oldest first. */
        sendToCalls(): { target: string; command: string; payload: unknown }[] {
            return [...sendToLog];
        },

        /** Define what `getState` returns, i.e. the value the SERVER holds, without
         *  touching the local cache or emitting a stateChange. That models a datapoint
         *  which changed while the frontend held no subscription — the case the cache
         *  freshness check exists for (issue #528). Unlisted IDs fall through to the
         *  real socket. Pass false to restore it. */
        mockServerState(byId: Record<string, MockValue> | false): void {
            __devSetGetState(byId === false ? null : (id) => (id in byId ? toState(byId[id]) : undefined));
        },

        /** Play a connection drop: consumers see `connected = false` and unsubscribe;
         *  the socket stays up. Follow with simulateReconnect. */
        simulateDisconnect(): void {
            __devSimulateDisconnect();
        },

        /** Play the reconnect after simulateDisconnect: `byId` is what the
         *  revalidation pass fetched, cached before the consumers re-subscribe (#900). */
        simulateReconnect(byId: Record<string, MockValue>): void {
            __devSimulateReconnect(Object.fromEntries(Object.entries(byId).map(([id, v]) => [id, toState(v)])));
        },

        /** Whether the cached value for `id` is currently considered trustworthy
         *  without a round-trip (live subscription, or confirmed very recently). */
        isFresh(id: string): boolean {
            return isStateFresh(id);
        },

        /** Seed datapoint popup triggers and arm them (screenshot mode disables
         *  them by default so a real trigger can't pop into a shot). `false`
         *  clears and disarms. Reset writes stay blocked in screenshot mode. */
        dpTriggers(triggers: PopupTrigger[] | false): void {
            __devForceDpTriggers(triggers !== false);
            withSuppressedDirty(() => usePopupConfigStore.setState({ triggers: triggers === false ? [] : triggers }));
        },

        /** Run the overview's health checks (orphaned DPs, widget references to
         *  missing DPs) even in screenshot mode. Off by default so a shot never
         *  shows what the demo instance happens to be missing; set the flag
         *  before the overview mounts, the hooks read it once per refresh. */
        healthChecks(on = true): void {
            __devForceHealthChecks(on);
        },

        /** Fake a lost ioBroker connection (offline banner, greyed widgets, status
         *  overview "unknown"). Screenshot mode ignores the real socket, which is
         *  always dead behind the harness. */
        connectionLost(on = true): void {
            __devForceConnectionLost(on);
        },

        /** Arm condition rules with "reload widget". Off in screenshot mode by
         *  default — a widget remounting mid-shot would corrupt the image. */
        conditionRefresh(on = true): void {
            __devForceConditionRefresh(on);
        },

        /** Arm condition rules with "send a message". The write stays blocked —
         *  read what would have gone out with `sentMessages()`. */
        conditionNotify(on = true): void {
            __devForceConditionNotify(on);
            if (on) __devClearSentMessages();
        },

        /** Datapoint writes the UI performed, oldest first. Call with `true` to
         *  arm/clear the log first — it stays off until a test asks for it, so
         *  normal screenshot runs record nothing. Lets a test assert the raw value
         *  a control converted to (slat angle on a 0…1 or -90…90 datapoint). */
        writes(reset = false): DevWrite[] {
            if (reset) {
                __devSetWriteLog(true);
                return [];
            }
            return __devWrites();
        },

        /** Arm the write log AND keep the writes off the socket, so a test that
         *  clicks a control does not deposit its invented datapoints in the
         *  ioBroker the dev server proxies. The local echo still runs. Pass false
         *  to let writes through again. */
        captureWrites(on = true): void {
            __devSetBlockWrites(on);
            __devSetWriteLog(on);
        },

        /** Every section of the widget edit dialog starts open (tests that fill in
         *  settings). The structure test leaves it off - folding is what it checks. */
        unfoldSections(on = true): void {
            __devSetUnfoldSections(on);
        },

        /** The most recent datapoint write, or null while the log is not armed. */
        get lastWrite(): DevWrite | null {
            const all = __devWrites();
            return all.length ? all[all.length - 1] : null;
        },

        /** Payloads that `send()` swallowed because screenshot mode blocks writes. */
        sentMessages(): unknown[] {
            return __devSentMessages().map((raw) => {
                try {
                    return JSON.parse(raw);
                } catch {
                    return raw;
                }
            });
        },

        /** Seed popup views so a `popup-view` action has something to render. */
        popupViews(views: PopupView[]): void {
            withSuppressedDirty(() => usePopupConfigStore.setState({ views }));
        },

        /** The STORED widgets of one popup view — what an in-popup edit wrote back,
         *  placeholders and all (#778). */
        popupViewWidgets(viewId: string): WidgetConfig[] | null {
            return usePopupConfigStore.getState().views.find((v) => v.id === viewId)?.widgets ?? null;
        },

        /** Read back what the popup store currently holds (views by id/name plus the
         *  widget-type assignments), so a test can assert on state instead of DOM. */
        popupState(): { views: { id: string; name: string }[]; typeDefaults: Record<string, string> } {
            const s = usePopupConfigStore.getState();
            return {
                views: s.views.map((v) => ({ id: v.id, name: v.name })),
                typeDefaults: { ...s.typeDefaults },
            };
        },

        /** Rename a view through the store action, i.e. flagging a built-in as
         *  user-edited — the state a test needs to check that customised built-ins
         *  are protected. */
        popupRename(viewId: string, name: string): void {
            withSuppressedDirty(() => usePopupConfigStore.getState().updateViewName(viewId, name));
        },

        /** Delete a view the way Admin › Popups does (a built-in is remembered as deleted). */
        popupRemoveView(viewId: string): void {
            withSuppressedDirty(() => usePopupConfigStore.getState().removeView(viewId));
        },

        /** Read the row type → view picks (Admin › Popups › Listenzeilen, #925). */
        popupRowTypeViews(): Record<string, string> {
            return { ...(usePopupConfigStore.getState().rowTypeViews ?? {}) };
        },

        /** Replace the widget-type → view assignments (Admin › Popups › Widget-Typ-Standards). */
        popupTypeDefaults(typeDefaults: Record<string, string>): void {
            withSuppressedDirty(() => usePopupConfigStore.setState({ typeDefaults }));
        },

        /** Reproduce a pre-existing installation: every shipped built-in plus the
         *  widget-type assignments that used to be seeded automatically. A fresh
         *  install (which is what the harness boots into) no longer gets them, so
         *  a test that exercises them has to ask for them. */
        popupBuiltins(): void {
            withSuppressedDirty(() =>
                usePopupConfigStore.setState({
                    views: BUILTIN_VIEWS.map((v) => ({ ...v, widgets: v.widgets.map((w) => ({ ...w })) })),
                    typeDefaults: { ...BUILTIN_TYPE_DEFAULTS },
                }),
            );
        },

        /** Arm the message runtime (off in screenshot mode so a real notice can't
         *  pop into a shot). Writes stay blocked either way. */
        messages(on = true): void {
            __devForceMessages(on);
        },

        /** Push messages straight into the toast queue, skipping the datapoint
         *  plumbing. `scope` (optional) sets what the target filter is matched
         *  against; without it every message is in scope. */
        messageIngest(messages: AuraMessage[], scope?: MessageScope): void {
            const store = useMessagesStore.getState();
            if (scope) store.setScope(scope);
            for (const msg of messages) store.ingest(msg);
        },

        /** Forget which messages this browser has already shown, so a test can
         *  replay the same ids. Models a fresh page load, session state included. */
        messagesReset(): void {
            clearSessionHandled();
            useMessagesStore.setState({ seen: {}, lastSeenTs: 0, open: [], history: [], unreadCount: 0 });
        },

        /** Deliver an archive the way the history datapoint does, so the reload
         *  restore runs. `firstDelivery` is the priming value right after a
         *  subscribe — pair it with messagesReset() to model a page load. */
        messagesDeliverHistory(history: AuraMessage[], firstDelivery = false): void {
            applyMessageHistory(history, firstDelivery);
        },

        /** Severities that survive a reload (config.messageDefaults normally
         *  supplies this). */
        messagesRestoreSeverities(severities: MessageSeverity[]): void {
            useMessagesStore.setState({ restoreSeverities: severities });
        },

        /** Seed the archive mirror (what the Meldungen widget lists) without
         *  writing the history datapoint. Does NOT raise toasts — use
         *  messageIngest for that. */
        messagesHistory(history: AuraMessage[]): void {
            // Also seed the cache the subscription reads from. Without this the
            // live datapoint wins the moment it delivers, and on an instance that
            // actually holds messages the seeded archive is gone before the
            // assertions run.
            __devInjectState(`${NS}.messages.history`, toState(JSON.stringify(history)));
            useMessagesStore.setState({
                history,
                unreadCount: history.filter((m) => !m.read).length,
            });
        },

        /** Toasts per screen position before the rest queue up (config.messageDefaults
         *  normally supplies this). */
        messagesMaxVisible(n: number): void {
            useMessagesStore.setState({ maxVisible: n });
        },

        /** Pretend a toast layer is / is not mounted — models a route that only
         *  reads the archive (admin history, widget editor). */
        messagesDisplayActive(active: boolean): void {
            useMessagesStore.setState({ displayActive: active });
        },

        /** Which message ids this browser has already handled, id → timestamp. */
        messagesSeen(): Record<string, number> {
            return useMessagesStore.getState().seen;
        },

        /** The timeline the advanced chart resamples stacked series onto before echarts
         *  stacks them by index. Exposed because the stacking itself only exists on a
         *  canvas, while this is where it can actually be wrong (issue #541). */
        stackAlign(series: StackableSeries[], data: StackPoint[][]): StackPoint[][] {
            return alignStackedSeries(series, data);
        },

        /** Last known value per series for the tooltip rows echarts leaves out — it only lists
         *  series with a point at exactly the hovered x (issue #898). */
        carriedValues(data: StackPoint[][], ts: number, eligible: (idx: number) => boolean): (number | null)[] {
            return carriedValues(data, ts, eligible);
        },

        /** Share each stacked value has of its stack total, per series and data index (issue
         *  #569). Same reason as `stackAlign`: the percentages end up as canvas text, while this
         *  is where they can actually be wrong. */
        stackShares(series: StackableSeries[], data: StackDatum[][]): (number | null)[][] {
            return stackShares(series, data);
        },

        /** Stroke width the advanced chart gives a series. 0 for a stacked band, whose outline
         *  would otherwise draw a full-width line wherever the series sits at 0 (issue #541). */
        seriesLineWidth(series: StackableSeries): number {
            return outlineWidthFor(series);
        },

        /** Fill opacity the advanced chart gives an area series. A stacked band is opaque, so it
         *  shows the colour that was picked instead of a paler mix with the background; the
         *  series' own `areaOpacity` (percent) overrides that (issue #557). */
        seriesAreaOpacity(series: StackableSeries): number {
            return areaOpacityFor(series);
        },

        /** What the chart on screen actually plots, per series: name, point count, the
         *  first/last x value, all x values and the colour that reached the canvas. Lets a screenshot
         *  script verify the curve covers the whole window before saving the image — an
         *  empty tail is invisible in a thumbnail — and lets a test check that a
         *  configured `var(--token)` arrived resolved (a canvas drops it unresolved). */
        chartSeries():
            | {
                  name: unknown;
                  points: number;
                  first: unknown;
                  last: unknown;
                  xs: unknown[];
                  ys: unknown[];
                  color: unknown;
                  step: unknown;
                  smooth: unknown;
                  lineType: unknown;
              }[]
            | null {
            const el = document.querySelector('[_echarts_instance_]');
            const inst = el instanceof HTMLElement ? getInstanceByDom(el) : undefined;
            if (!inst) return null;
            const opt = inst.getOption() as
                | {
                      series?: {
                          name?: unknown;
                          data?: unknown[];
                          itemStyle?: { color?: unknown };
                          color?: unknown;
                          step?: unknown;
                          smooth?: unknown;
                          lineStyle?: { type?: unknown };
                      }[];
                  }
                | undefined;
            // An instance that exists but has no option yet answers undefined —
            // asking too early must read as "not ready", not throw.
            if (!opt) return null;
            return (opt.series ?? []).map((s) => {
                const data = s.data ?? [];
                const at = (p: unknown) => (Array.isArray(p) ? p[0] : p);
                return {
                    name: s.name,
                    points: data.length,
                    first: at(data[0]),
                    last: at(data[data.length - 1]),
                    // Every x value, so a test can look at the SPACING of the points and not
                    // just at the ends - a duplicate bar half a step in front of the first one
                    // is invisible in a count (issue #685).
                    xs: data.map(at),
                    ys: data.map((p) => (Array.isArray(p) ? p[1] : p)),
                    color: s.itemStyle?.color ?? s.color,
                    // Step line vs. curve (issue #718).
                    step: s.step,
                    smooth: s.smooth,
                    // Dashed/dotted lines of a multi-series JSON payload (issue #926).
                    lineType: s.lineStyle?.type,
                };
            });
        },

        /** Tags the series models of the n-th chart and reports how many earlier tags are still
         *  there. A series echarts drops and recreates (and draws in again from the left) comes
         *  back untagged — a live value must keep every model (issue #1015). */
        chartSeriesKept(index = 0): { total: number; kept: number } | null {
            const el = document.querySelectorAll('[_echarts_instance_]')[index];
            const inst = el instanceof HTMLElement ? getInstanceByDom(el) : undefined;
            if (!inst) return null;
            const model = (inst as unknown as { getModel(): { getSeries(): Record<string, unknown>[] } }).getModel();
            const list = model.getSeries();
            const kept = list.filter((s) => s.__auraTag === true).length;
            for (const s of list) s.__auraTag = true;
            return { total: list.length, kept };
        },

        /** Dispatches an echarts action on the n-th chart, the way a click would — e.g.
         *  `{ type: 'legendUnSelect', name }` hides a series via its legend (issue #1014). */
        chartAction(action: Record<string, unknown>, index = 0): boolean {
            const el = document.querySelectorAll('[_echarts_instance_]')[index];
            const inst = el instanceof HTMLElement ? getInstanceByDom(el) : undefined;
            if (!inst) return false;
            inst.dispatchAction(action as Parameters<typeof inst.dispatchAction>[0]);
            return true;
        },

        /** grid + axes of the chart currently on screen, as echarts resolved them. The axis
         *  reserve and the right-axis switch only exist in the rendered option — on the canvas
         *  they are pixels, and pixels are not what a test should assert on (issue #541).
         *  `xExtent` is the time window the x axis really frames: `setOption` merges, so a
         *  min/max the option no longer carries can still be pinning it (issue #594).
         *  `index` picks the n-th chart on the page (linked charts, issue #871). */
        chartAxes(index = 0): {
            grid: unknown;
            yAxis: unknown;
            xAxis: unknown;
            legend: unknown;
            xExtent: [number, number] | null;
        } | null {
            const el = document.querySelectorAll('[_echarts_instance_]')[index];
            const inst = el instanceof HTMLElement ? getInstanceByDom(el) : undefined;
            if (!inst) return null;
            // A chart that has just been mounted (or replaced by one with a new widget id) can
            // answer before it holds an option at all — that is a "not ready yet", not a failure.
            const opt = inst.getOption() as
                | { grid?: unknown[]; yAxis?: unknown[]; xAxis?: unknown[]; legend?: unknown[] }
                | undefined;
            if (!opt) return null;
            let xExtent: [number, number] | null = null;
            try {
                const axis = (
                    inst as unknown as {
                        getModel(): {
                            getComponent(t: string): { axis: { scale: { getExtent(): [number, number] } } } | undefined;
                        };
                    }
                )
                    .getModel()
                    .getComponent('xAxis');
                xExtent = axis ? axis.axis.scale.getExtent() : null;
            } catch {
                xExtent = null;
            }
            // Round-trip through JSON so the formatter functions echarts adds are dropped and
            // the result survives the trip out of the page.
            return JSON.parse(
                JSON.stringify({
                    grid: opt.grid?.[0] ?? null,
                    yAxis: opt.yAxis ?? null,
                    xAxis: opt.xAxis?.[0] ?? null,
                    // The legend is canvas-drawn too, so its colour is worth reading
                    // back: it carried a token that never resolved.
                    legend: opt.legend?.[0] ?? null,
                    xExtent,
                }),
            );
        },

        /** Vertical mark lines of the chart on screen (the "now" line): x value and colour each. */
        chartMarkLines(): { x: unknown; color: unknown; label: string | null; position: unknown }[] | null {
            const el = document.querySelector('[_echarts_instance_]');
            const inst = el instanceof HTMLElement ? getInstanceByDom(el) : undefined;
            if (!inst) return null;
            type MarkLineLabel = { show?: boolean; formatter?: unknown; position?: unknown };
            const opt = inst.getOption() as
                | {
                      series?: {
                          markLine?: {
                              data?: { xAxis?: unknown }[];
                              lineStyle?: { color?: unknown };
                              label?: MarkLineLabel;
                          };
                      }[];
                  }
                | undefined;
            if (!opt) return null;
            const labelOf = (l: MarkLineLabel | undefined) =>
                l?.show && typeof l.formatter === 'function' ? String((l.formatter as () => unknown)()) : null;
            return (opt.series ?? []).flatMap((s) =>
                (s.markLine?.data ?? [])
                    .filter((d) => d.xAxis !== undefined)
                    .map((d) => ({
                        x: d.xAxis,
                        color: s.markLine?.lineStyle?.color,
                        label: labelOf(s.markLine?.label),
                        position: s.markLine?.label?.position,
                    })),
            );
        },

        /** Every text echarts painted, in the order zrender draws it. Axis labels are canvas
         *  pixels with no DOM node, so this is the only way a test can read what a tick
         *  actually says — e.g. that it honours the widget's decimals (issue #548). */
        chartTexts(index = 0): string[] | null {
            const el = document.querySelectorAll('[_echarts_instance_]')[index];
            const inst = el instanceof HTMLElement ? getInstanceByDom(el) : undefined;
            if (!inst) return null;
            const zr = inst.getZr() as unknown as {
                storage: { getDisplayList(update?: boolean): { style?: { text?: unknown } }[] };
            };
            return zr.storage
                .getDisplayList(true)
                .map((d) => d.style?.text)
                .filter((t): t is string => typeof t === 'string' && t.trim() !== '');
        },

        /** Every painted text with its box in canvas px — whether axis label strips overlap or
         *  run off the canvas cannot be told from the texts alone (issue #959). */
        chartTextBoxes(index = 0): { text: string; x: number; y: number; width: number; height: number }[] | null {
            const el = document.querySelectorAll('[_echarts_instance_]')[index];
            const inst = el instanceof HTMLElement ? getInstanceByDom(el) : undefined;
            if (!inst) return null;
            type Box = { x: number; y: number; width: number; height: number };
            type Rect = Box & { clone(): Rect; applyTransform(m: unknown): void };
            const zr = inst.getZr() as unknown as {
                storage: {
                    getDisplayList(update?: boolean): {
                        style?: { text?: unknown };
                        getBoundingRect(): Rect;
                        getComputedTransform(): unknown;
                    }[];
                };
            };
            return zr.storage
                .getDisplayList(true)
                .filter((d) => typeof d.style?.text === 'string' && (d.style.text as string).trim() !== '')
                .map((d) => {
                    // The bounding rect is local to the text; its transform carries the axis offset.
                    const r = d.getBoundingRect().clone();
                    const m = d.getComputedTransform();
                    if (m) r.applyTransform(m);
                    return { text: d.style!.text as string, x: r.x, y: r.y, width: r.width, height: r.height };
                });
        },

        /** The value range every y axis of the chart really spans, in axis order (issue #959). */
        chartYExtents(index = 0): [number, number][] | null {
            const el = document.querySelectorAll('[_echarts_instance_]')[index];
            const inst = el instanceof HTMLElement ? getInstanceByDom(el) : undefined;
            if (!inst) return null;
            try {
                const model = (
                    inst as unknown as {
                        getModel(): {
                            getComponent(
                                t: string,
                                i: number,
                            ): { axis: { scale: { getExtent(): [number, number] } } } | undefined;
                        };
                    }
                ).getModel();
                const out: [number, number][] = [];
                for (let i = 0; ; i++) {
                    const c = model.getComponent('yAxis', i);
                    if (!c) break;
                    out.push(c.axis.scale.getExtent());
                }
                return out;
            } catch {
                return null;
            }
        },

        /** Record the editor's undo history (off in screenshot mode, on in the admin)
         *  and install its Ctrl+Z / Ctrl+Y handler, so a test can drive the real
         *  store → persist → history chain. `false` stops and forgets everything. */
        editHistory(on = true): void {
            uninstallShortcuts?.();
            uninstallShortcuts = null;
            if (on) {
                startEditHistory();
                uninstallShortcuts = installUndoRedoShortcuts();
            } else {
                stopEditHistory();
            }
        },
        undo(): boolean {
            return undo();
        },
        redo(): boolean {
            return redo();
        },
        /** Stack depths plus, per undo entry (newest first), the store keys it touches. */
        history(): { undo: number; redo: number; keys: string[][] } {
            const e = historyEntries();
            return { undo: e.undo.length, redo: e.redo.length, keys: e.undo.map((x) => x.changes.map((c) => c.key)) };
        },
    };

    (window as unknown as Record<string, unknown>).__auraShot = api;
    console.log('[aura screenshot] harness ready — window.__auraShot');
}

installScreenshotApi();
