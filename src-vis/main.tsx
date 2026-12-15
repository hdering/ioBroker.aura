// First, before anything with side effects: refuses to start when the page did not
// come from Aura's own server (see bootGuard.ts).
import './bootGuard';
// Settings handed over from Aura's old own port - before any store reads localStorage.
import './utils/handoff';
import { StrictMode, Suspense, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { createHashRouter, RouterProvider, Navigate } from 'react-router-dom';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
import './index.css';

import App from './App';
import { t } from './i18n';
import { setWidgetRegistryTranslator } from './widgetRegistry';
import { ThemeProvider } from './ThemeProvider';
import { lazyWithReload, installChunkErrorRecovery } from './utils/lazyWithReload';
import { setScreenshotMode, isScreenshotMode } from './store/persistManager';
import { applyCachedThemeMode } from './utils/themeModeCache';
import { publishScrollbarGutter } from './utils/scrollbarGutter';
// Side-effect import: points @iconify/react at Aura's own /icons endpoint before
// the first <Icon> can fire a request at the public (and widely blocked) hosts.
import './utils/iconifyLoader';
import { FEATURES } from './featureFlags';
import DiagnosticsOverlay from './components/DiagnosticsOverlay';
import { installDiagErrorLog } from './utils/webComponentDiag';

// Widget names and hints in the frontend language (they are written in German).
setWidgetRegistryTranslator(t);

// Recharts' ResponsiveContainer logs a "width(-1) and height(-1) of chart should be
// greater than 0" warning when a chart briefly renders inside a hidden tab (container
// measured at 0/-1) before its ResizeObserver fires. It is purely cosmetic — the chart
// redraws correctly once visible — so we filter just that one message to keep the
// console clean. Every other warning passes through untouched.
const __origWarn = console.warn.bind(console);
console.warn = (...args: unknown[]) => {
    if (typeof args[0] === 'string' && args[0].includes('of chart should be greater than 0')) return;
    __origWarn(...args);
};

installChunkErrorRecovery();
// errors and warnings since load for the ?diag=1 report (devices without a console)
installDiagErrorLog();

// react-draggable (twice inside react-grid-layout) marks <body> with a class on every
// drag start and adds `.react-draggable-transparent-selection *::selection` - a rule
// on EVERY element, so toggling that body class restyles the whole page (13 000
// elements, ~100 ms twice per drag in the admin editor). It only creates that style
// element when it is missing: an empty one with its id disarms the rule. Text
// selection on grid items is suppressed in index.css instead.
if (typeof document !== 'undefined' && !document.getElementById('react-draggable-style-el')) {
    const el = document.createElement('style');
    el.id = 'react-draggable-style-el';
    document.head.appendChild(el);
}

// DEV-only screenshot harness: enabled with ?shot=1 so the documentation
// tooling can render widgets in controlled states. Never bundled in prod.
if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('shot')) {
    // Set screenshot mode synchronously (before React mounts and configLoader
    // can fire) so the real instance config is never pulled in over the demo.
    setScreenshotMode(true);
    import('./devtools/screenshotApi');
}

// Paint the DP-driven dark/light mode (aura.0.config.themeMode.frontend) from
// its per-device cache before React mounts. The DP itself only arrives once the
// socket has connected, so without this a tablet reloading after the nightly
// switch rendered the stored daytime theme first and visibly flipped to dark a
// moment later. The live DP value still overrides this on arrival.
if (!isScreenshotMode()) applyCachedThemeMode();

// Publish the reserved scrollbar gutter as --aura-sbw before the first paint, so
// scrollers whose rows bleed past the content box can keep their spacing even on
// the left and right (see .aura-bleed-* in index.css).
publishScrollbarGutter();

// Admin pages are large (editors, pickers, echart configurators) and are not
// needed by the public dashboard route. Lazy-loaded so the frontend bundle
// stays small for slow mobile/VPN clients.
const AdminLayout = lazyWithReload(() => import('./pages/admin/AdminLayout').then((m) => ({ default: m.AdminLayout })));
const AdminLogin = lazyWithReload(() => import('./pages/admin/AdminLogin').then((m) => ({ default: m.AdminLogin })));
const AdminDashboard = lazyWithReload(() =>
    import('./pages/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard })),
);
const AdminSettings = lazyWithReload(() =>
    import('./pages/admin/AdminSettings').then((m) => ({ default: m.AdminSettings })),
);
const AdminEditor = lazyWithReload(() => import('./pages/admin/AdminEditor').then((m) => ({ default: m.AdminEditor })));
const AdminWidgets = lazyWithReload(() =>
    import('./pages/admin/AdminWidgets').then((m) => ({ default: m.AdminWidgets })),
);
const AdminWidgetDesigner = lazyWithReload(() =>
    import('./pages/admin/AdminWidgetDesigner').then((m) => ({ default: m.AdminWidgetDesigner })),
);
const AdminAccess = lazyWithReload(() => import('./pages/admin/AdminAccess').then((m) => ({ default: m.AdminAccess })));
const AdminLayouts = lazyWithReload(() =>
    import('./pages/admin/AdminLayouts').then((m) => ({ default: m.AdminLayouts })),
);
const AdminDesign = lazyWithReload(() => import('./pages/admin/AdminDesign').then((m) => ({ default: m.AdminDesign })));
const AdminCssJs = lazyWithReload(() => import('./pages/admin/AdminCssJs').then((m) => ({ default: m.AdminCssJs })));
const AdminPopups = lazyWithReload(() => import('./pages/admin/AdminPopups').then((m) => ({ default: m.AdminPopups })));
const PopupViewEditor = lazyWithReload(() =>
    import('./pages/admin/PopupViewEditor').then((m) => ({ default: m.PopupViewEditor })),
);
const AdminMessages = lazyWithReload(() =>
    import('./pages/admin/AdminMessages').then((m) => ({ default: m.AdminMessages })),
);
const AdminAnnouncements = lazyWithReload(() =>
    import('./pages/admin/AdminAnnouncements').then((m) => ({ default: m.AdminAnnouncements })),
);
const AdminAutomations = lazyWithReload(() =>
    import('./pages/admin/AdminAutomations').then((m) => ({ default: m.AdminAutomations })),
);
const AdminBatteries = lazyWithReload(() =>
    import('./pages/admin/AdminBatteries').then((m) => ({ default: m.AdminBatteries })),
);
const AdminLoadTimes = lazyWithReload(() =>
    import('./pages/admin/AdminLoadTimes').then((m) => ({ default: m.AdminLoadTimes })),
);

function lazyRoute(Comp: ComponentType): JSX.Element {
    return (
        <Suspense fallback={<div style={{ padding: 24, color: 'var(--text-secondary)' }}>…</div>}>
            <Comp />
        </Suspense>
    );
}

const router = createHashRouter([
    { path: '/', element: <App /> },
    { path: '/tab/:tabSlug', element: <App /> },
    { path: '/view/:layoutSlug', element: <App /> },
    { path: '/view/:layoutSlug/tab/:tabSlug', element: <App /> },
    { path: '/view/:layoutSlug/s/:sectionSlug', element: <App /> },
    { path: '/view/:layoutSlug/s/:sectionSlug/tab/:tabSlug', element: <App /> },
    { path: '/admin/login', element: lazyRoute(AdminLogin) },
    {
        path: '/admin',
        element: lazyRoute(AdminLayout),
        children: [
            { index: true, element: lazyRoute(AdminDashboard) },
            { path: 'editor', element: lazyRoute(AdminEditor) },
            { path: 'theme', element: <Navigate to="/admin/design?tab=theme" replace /> },
            ...(FEATURES.widgetDesigner ? [{ path: 'widget-designer', element: lazyRoute(AdminWidgetDesigner) }] : []),
            { path: 'widgets', element: lazyRoute(AdminWidgets) },
            { path: 'layouts', element: lazyRoute(AdminLayouts) },
            { path: 'access', element: lazyRoute(AdminAccess) },
            { path: 'design', element: lazyRoute(AdminDesign) },
            { path: 'frontend', element: <Navigate to="/admin/design?tab=header" replace /> },
            { path: 'css-js', element: lazyRoute(AdminCssJs) },
            { path: 'popups', element: lazyRoute(AdminPopups) },
            { path: 'popups/:viewId', element: lazyRoute(PopupViewEditor) },
            { path: 'messages', element: lazyRoute(AdminMessages) },
            { path: 'announcements', element: lazyRoute(AdminAnnouncements) },
            { path: 'automations', element: lazyRoute(AdminAutomations) },
            { path: 'batteries', element: lazyRoute(AdminBatteries) },
            { path: 'loadtimes', element: lazyRoute(AdminLoadTimes) },
            { path: 'settings', element: lazyRoute(AdminSettings) },
        ],
    },
]);

// Remove the pre-React boot screen once JS has loaded and React is about to paint.
const bootEl = document.getElementById('aura-boot');
if (bootEl) {
    bootEl.classList.add('hidden');
    bootEl.addEventListener('transitionend', () => bootEl.remove(), { once: true });
}

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <ThemeProvider>
            <RouterProvider router={router} />
            <DiagnosticsOverlay />
        </ThemeProvider>
    </StrictMode>,
);
