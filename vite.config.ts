import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { createRequire } from 'node:module';

// lib/iconCache.js is plain CommonJS shared with the adapter runtime, so it is
// pulled in through require() instead of being duplicated as TypeScript.
const { createIconCache } = createRequire(path.resolve('package.json'))('./lib/iconCache.js') as {
  createIconCache: (o: { dir: string; log?: unknown; upstream?: boolean }) => {
    handle: (req: unknown, res: unknown, url: URL) => boolean;
  };
};

// Icons of installed ioBroker icon adapters (#716). Against a real instance the
// dev server asks that instance's Aura server — only it can read the adapters'
// storage (see adapterIconsTarget). Offline (loopback target, the harness) or
// with AURA_ADAPTER_ICONS_DIR set, every sub-folder of that folder (default: the
// test fixtures) plays one installed icon adapter.
const { createAdapterIcons, folderIconSource } = createRequire(path.resolve('package.json'))('./lib/adapterIcons.js') as {
  createAdapterIcons: (o: { source: unknown; log?: unknown }) => {
    handle: (req: unknown, res: unknown, url: URL) => boolean;
  };
  folderIconSource: (root: string) => unknown;
};

// The news widget's feed fetch (#854) — same module the adapter serves, so the
// dev server and the harness reach feeds without a running instance.
const { createFeedProxy } = createRequire(path.resolve('package.json'))('./lib/feedProxy.js') as {
  createFeedProxy: (o: { log?: unknown }) => {
    handle: (req: unknown, res: unknown, url: URL) => boolean;
  };
};

const DEFAULT_URL = 'http://192.168.188.168:8082';
const URL_FILE = path.resolve('.iobroker-url');

function readUrlFile(): string {
  // AURA_IOBROKER_URL wins over the file so a harness can aim the proxy
  // somewhere else for one run without touching the developer's .iobroker-url.
  const env = process.env.AURA_IOBROKER_URL?.trim();
  if (env) return env;
  try {
    const v = fs.readFileSync(URL_FILE, 'utf-8').trim();
    return v || DEFAULT_URL;
  } catch {
    return DEFAULT_URL;
  }
}

let proxyTarget = readUrlFile();

/**
 * Aura's own server behind the proxied instance, in the order to try (#997):
 * the web adapter extension `<target>/aura/` first — the way Aura is reached
 * once it has no port of its own — then the old port 8095 on the same host for
 * an instance whose extension is not switched on. AURA_SERVER_URL names one base
 * explicitly (may carry a path, e.g. `https://host:8082/aura/`). Empty when the
 * target is loopback (offline, the harness). Read per request, the proxy target
 * can change at runtime.
 */
function auraServerBases(): URL[] {
  const explicit = process.env.AURA_SERVER_URL?.trim();
  if (explicit) return [new URL(explicit.endsWith('/') ? explicit : `${explicit}/`)];
  try {
    const t = new URL(proxyTarget);
    if (/^(127\.|localhost$|\[?::1\]?$)/.test(t.hostname)) return [];
    if (t.port === '8095') return [new URL('/', t.origin)];
    return [new URL('/aura/', t.origin), new URL(`http://${t.hostname}:8095/`)];
  } catch {
    return [];
  }
}

/** Where `/adapter-icons/*` goes: null = serve the fixture folder, else Aura's server (auraServerBases). */
function adapterIconsTarget(): URL[] | null {
  if (process.env.AURA_ADAPTER_ICONS_DIR) return null;
  const bases = auraServerBases();
  return bases.length ? bases : null;
}

/**
 * Opt-in (AURA_DEV_VAULT=1): the dev server's `/api/aura` goes to the real
 * security API through the web extension (`<target>/aura/api/aura`), so a
 * login checks the instance's admin PIN and protected views unlock for real.
 * Off by default: the dev editor's local login (and every harness seeding a fake
 * session) relies on the API not being there.
 */
const devVault = process.env.AURA_DEV_VAULT === '1';

function ioBrokerDevPlugin(): Plugin {
  return {
    name: 'iobroker-dev-proxy',

    // Tell the boot-splash watchdog in index.html which host it is waiting for,
    // so a hanging target names itself instead of spinning anonymously. Read per
    // request, because /api/dev/set-iobroker-url can retarget the proxy at
    // runtime. `ctx.server` is only set while serving — a production build,
    // which has no proxy at all, gets nothing injected.
    transformIndexHtml(html, ctx) {
      if (!ctx.server) return;
      return {
        html,
        tags: [{
          tag: 'script',
          children: `window.__auraDevProxyTarget=${JSON.stringify(proxyTarget)};`,
          injectTo: 'head',
        }, {
          // Web adapter with authentication: without a session every request is
          // redirected to its login page, and the socket just closes. Go there
          // and come back to the same page. Automated browsers stay where they are.
          tag: 'script',
          children: `if(!navigator.webdriver&&!/[?&]shot=1/.test(location.href))
fetch('/socket.io/?authcheck=1',{redirect:'manual',cache:'no-store'}).then(function(r){
if(r.type==='opaqueredirect')location.replace('/login/index.html?href='+encodeURIComponent(location.pathname+location.search+location.hash));
}).catch(function(){});`,
          injectTo: 'head',
        }],
      };
    },

    configureServer(server) {

      // Same-origin Iconify API, identical to the one the adapter serves in
      // production (lib/iconCache.js). Without it the dev server would still
      // pull icons from api.iconify.design and the harness would test a path
      // no real installation uses.
      const iconCache = createIconCache({ dir: path.resolve('node_modules/.cache/aura'), log: console });
      server.middlewares.use((req, res, next) => {
        if (!iconCache.handle(req, res, new URL(req.url ?? '', 'http://localhost'))) next();
      });
      // React for ioBroker web components, as main.js answers it (reactEsmFile):
      // a component built with React imports /lib/esm/react-19.js next to /adapter/.
      server.middlewares.use((req, res, next) => {
        const m = /^\/lib\/esm\/(react-1[89]\.js)$/.exec(new URL(req.url ?? '', 'http://localhost').pathname);
        if (!m) return next();
        const file = path.resolve('node_modules/@iobroker/web-components/build/esm', m[1]);
        fs.readFile(file, (err, data) => {
          if (err) return next();
          res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
          res.end(data);
        });
      });
      const feedProxy = createFeedProxy({ log: console });
      server.middlewares.use((req, res, next) => {
        if (!feedProxy.handle(req, res, new URL(req.url ?? '', 'http://localhost'))) next();
      });
      const adapterIcons = createAdapterIcons({
        source: folderIconSource(path.resolve(process.env.AURA_ADAPTER_ICONS_DIR || 'tools/fixtures/adapter-icons')),
        log: console,
      });
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '', 'http://localhost');
        if (!url.pathname.startsWith('/adapter-icons/')) return next();
        const targets = adapterIconsTarget();
        if (!targets) {
          if (!adapterIcons.handle(req, res, url)) next();
          return;
        }
        // The extension first, the old port when it is not there (404 = web
        // without the extension, error = nothing listening).
        const attempt = (i: number) => {
          const target = targets[i];
          const last = i === targets.length - 1;
          const lib = target.protocol === 'https:' ? https : http;
          const up = lib.request(
            {
              hostname: target.hostname,
              port: target.port || (target.protocol === 'https:' ? 443 : 80),
              path: `${target.pathname.replace(/\/$/, '')}${req.url}`,
              method: req.method,
              rejectUnauthorized: false,
              timeout: 15000,
            } as http.RequestOptions,
            (upRes) => {
              if (upRes.statusCode === 404 && !last) {
                upRes.resume();
                attempt(i + 1);
                return;
              }
              res.writeHead(upRes.statusCode ?? 502, upRes.headers);
              upRes.pipe(res);
            },
          );
          up.on('timeout', () => up.destroy(new Error('timeout')));
          up.on('error', (e) => {
            if (!last) return attempt(i + 1);
            if (res.headersSent) return res.end();
            res.writeHead(502, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: `Aura server ${target.href} unreachable: ${e.message}`, sets: [] }));
          });
          up.end();
        };
        attempt(0);
      });

      // Server-side iframe proxy – strips X-Frame-Options so pages can be embedded
      server.middlewares.use('/proxy', (req, res) => {
        const rawUrl = new URL(req.url ?? '', 'http://localhost').searchParams.get('url');
        if (!rawUrl) { res.writeHead(400); res.end('Missing url parameter'); return; }
        try {
          const target = new URL(rawUrl);
          if (!['http:', 'https:'].includes(target.protocol)) { res.writeHead(400); res.end('Only http/https'); return; }
          const lib = target.protocol === 'https:' ? https : http;
          const stripHeaders = new Set([
            'x-frame-options', 'content-security-policy', 'x-content-type-options',
            'x-xss-protection', 'cross-origin-resource-policy',
            'cross-origin-embedder-policy', 'cross-origin-opener-policy',
          ]);
          const fwdHeaders: Record<string, string> = {
            'Accept': req.headers['accept'] as string || 'text/html,*/*',
            'Accept-Language': req.headers['accept-language'] as string || 'en',
            'User-Agent': 'Mozilla/5.0 (ioBroker-Aura)',
          };
          for (const k of ['content-type', 'content-length']) {
            if (req.headers[k]) fwdHeaders[k.split('-').map((p: string) => p[0].toUpperCase() + p.slice(1)).join('-')] = req.headers[k] as string;
          }
          const proxyReq = lib.request({
            hostname: target.hostname,
            port: target.port || (target.protocol === 'https:' ? 443 : 80),
            path: target.pathname + target.search,
            method: req.method || 'GET',
            timeout: 15000,
            headers: fwdHeaders,
            rejectUnauthorized: false,
          } as http.RequestOptions, (proxyRes) => {
            if ((proxyRes.statusCode === 301 || proxyRes.statusCode === 302) && proxyRes.headers.location) {
              const abs = new URL(proxyRes.headers.location, rawUrl).toString();
              const rh: Record<string, string | string[]> = {};
              for (const [k, v] of Object.entries(proxyRes.headers)) {
                if (!stripHeaders.has(k.toLowerCase()) && v !== undefined) rh[k] = v as string | string[];
              }
              rh['location'] = `/proxy?url=${encodeURIComponent(abs)}`;
              res.writeHead(proxyRes.statusCode!, rh);
              res.end();
              return;
            }
            const outHeaders: Record<string, string | string[]> = {};
            for (const [k, v] of Object.entries(proxyRes.headers)) {
              if (!stripHeaders.has(k.toLowerCase()) && v !== undefined) outHeaders[k] = v as string | string[];
            }
            res.writeHead(proxyRes.statusCode ?? 200, outHeaders);
            proxyRes.pipe(res, { end: true });
          });
          proxyReq.on('timeout', () => { proxyReq.destroy(); if (!res.headersSent) { res.writeHead(504); res.end('Proxy timeout'); } });
          proxyReq.on('error', (e) => { if (!res.headersSent) { res.writeHead(502); res.end(e.message); } });
          req.pipe(proxyReq, { end: true });
        } catch {
          res.writeHead(400); res.end('Invalid URL');
        }
      });

      // Server-side iCal proxy – avoids CORS restrictions in the browser
      server.middlewares.use('/proxy/ical', (req, res) => {
        const rawUrl = new URL(req.url ?? '', 'http://localhost').searchParams.get('url');
        if (!rawUrl) { res.writeHead(400); res.end('Missing url parameter'); return; }
        try {
          const target = new URL(rawUrl);
          const lib = target.protocol === 'https:' ? https : http;
          const options: http.RequestOptions = {
            hostname: target.hostname,
            port: target.port || (target.protocol === 'https:' ? 443 : 80),
            path: target.pathname + target.search,
            method: 'GET',
            headers: {
              'User-Agent': 'Mozilla/5.0 (ioBroker-Aura)',
              'Accept': 'text/calendar, */*',
            },
          };
          const proxyReq = lib.request(options, (proxyRes) => {
            // Follow single redirect
            if ((proxyRes.statusCode === 301 || proxyRes.statusCode === 302) && proxyRes.headers.location) {
              const redir = new URL(proxyRes.headers.location);
              const rLib = redir.protocol === 'https:' ? https : http;
              rLib.get(proxyRes.headers.location, { headers: options.headers }, (rRes) => {
                res.writeHead(rRes.statusCode ?? 200, {
                  'Content-Type': rRes.headers['content-type'] ?? 'text/calendar; charset=utf-8',
                  'Access-Control-Allow-Origin': '*',
                });
                rRes.pipe(res, { end: true });
              }).on('error', (e) => { res.writeHead(502); res.end(e.message); });
              return;
            }
            res.writeHead(proxyRes.statusCode ?? 200, {
              'Content-Type': proxyRes.headers['content-type'] ?? 'text/calendar; charset=utf-8',
              'Access-Control-Allow-Origin': '*',
            });
            proxyRes.pipe(res, { end: true });
          });
          proxyReq.on('error', (e) => { if (!res.headersSent) { res.writeHead(502); res.end(e.message); } });
          proxyReq.end();
        } catch {
          res.writeHead(400); res.end('Invalid URL');
        }
      });

      // Endpoint to update the proxy target at runtime
      server.middlewares.use('/api/dev/set-iobroker-url', (req, res) => {
        if (req.method !== 'POST') { res.writeHead(405); res.end(); return; }
        let body = '';
        req.on('data', (d) => (body += d));
        req.on('end', () => {
          try {
            const { url } = JSON.parse(body);
            if (url) {
              proxyTarget = url;
              fs.writeFileSync(URL_FILE, url, 'utf-8');
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, target: proxyTarget }));
          } catch {
            res.writeHead(400); res.end('Bad request');
          }
        });
      });

      // Pure web sockets (@iobroker/ws) open their WebSocket at the ROOT path
      // (ws://host/?sid=…), not under /socket.io — so the '/socket.io' proxy
      // below never sees them and Vite's HMR server kills the upgrade
      // (CLOSE_ABNORMAL). Production aura's main.js already forwards root `/`
      // upgrades; mirror that here for dev. Vite's own HMR socket uses the
      // 'vite-hmr' subprotocol, so we leave those untouched.
      server.httpServer?.on('upgrade', (req, socket, _head) => {
        try {
          const subproto = String(req.headers['sec-websocket-protocol'] ?? '');
          if (subproto.includes('vite-hmr')) return; // Vite HMR — let Vite handle it
          const reqUrl = new URL(req.url ?? '/', 'http://localhost');
          if (reqUrl.pathname !== '/' || !reqUrl.searchParams.has('sid')) return; // not pure-ws
          const target = new URL(proxyTarget);
          const secure = target.protocol === 'https:';
          const lib = secure ? https : http;
          const headers: Record<string, string> = {
            Connection: 'Upgrade',
            Upgrade: 'websocket',
            Host: target.host,
            'Sec-WebSocket-Version': (req.headers['sec-websocket-version'] as string) || '13',
            'Sec-WebSocket-Key': req.headers['sec-websocket-key'] as string,
          };
          if (req.headers['sec-websocket-protocol']) headers['Sec-WebSocket-Protocol'] = subproto;
          if (req.headers['cookie']) headers['Cookie'] = req.headers['cookie'] as string;
          const proxyReq = lib.request({
            hostname: target.hostname,
            port: target.port || (secure ? 443 : 80),
            path: reqUrl.pathname + reqUrl.search,
            method: 'GET',
            headers,
            rejectUnauthorized: false,
          } as http.RequestOptions);
          proxyReq.on('upgrade', (proxyRes, proxySocket) => {
            const lines = [
              'HTTP/1.1 101 Switching Protocols',
              'Upgrade: websocket',
              'Connection: Upgrade',
              `Sec-WebSocket-Accept: ${proxyRes.headers['sec-websocket-accept']}`,
            ];
            if (proxyRes.headers['sec-websocket-protocol'])
              lines.push(`Sec-WebSocket-Protocol: ${proxyRes.headers['sec-websocket-protocol']}`);
            socket.write(lines.join('\r\n') + '\r\n\r\n');
            proxySocket.pipe(socket);
            socket.pipe(proxySocket);
            proxySocket.on('error', () => socket.destroy());
            socket.on('error', () => proxySocket.destroy());
          });
          proxyReq.on('error', () => socket.destroy());
          proxyReq.end();
        } catch {
          socket.destroy();
        }
      });
    },
  };
}

// Relative asset URLs ('./assets/…'): the same build is served at the root of
// Aura's own server (port 8095) and under '/aura/' behind the optional web
// adapter extension (lib/webExtension.js). Chunks resolve against the URL of the
// module that imports them, so neither path is baked in. The dev server treats a
// relative base as '/'.
const base = process.env.VITE_BASE ?? './';

export default defineConfig({
  base,
  plugins: [react(), ioBrokerDevPlugin()],
  // When this bundle was built. The package version stays the same between releases
  // (a GitHub install of main is still 0.98.0), so it cannot tell an old bundle in a
  // browser that never reloaded from the current one — the render report names both.
  define: {
    __AURA_BUILD__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC'),
  },
  // The dependency scan starts from the app's own index.html only. By default it takes
  // every *.html in the project, and the ioBroker dev server's copies under .dev-server/
  // made it hang for good on a cold start (empty node_modules/.vite).
  optimizeDeps: {
    entries: ['index.html'],
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      // Proxy socket.io (HTTP polling + WebSocket) to ioBroker.
      // secure:false lets HTTPS targets with self-signed certs work in dev.
      '/socket.io': {
        target: proxyTarget,
        ws: true,
        changeOrigin: true,
        secure: false,
      },
      // Login page of a web adapter with authentication switched on. The socket
      // answers „reauthenticate“ without a session, and that session has to be a
      // cookie of the dev server's own origin (transformIndexHtml above sends the browser here).
      // Cookies ignore the port, so one login covers every dev server on localhost.
      // „Secure“ is dropped, the dev server speaks plain http.
      '^/(login|logout|oauth)(/|\\?|$)': {
        target: proxyTarget,
        changeOrigin: true,
        secure: false,
        configure: (proxy) => {
          proxy.on('proxyRes', (res) => {
            const cookies = res.headers['set-cookie'];
            if (cookies) res.headers['set-cookie'] = cookies.map((c) => c.replace(/;\s*secure/gi, ''));
          });
        },
      },
      // The server-side security API. Without this, /api/aura fell into vite's
      // SPA fallback — index.html with status 200, which the login page read as
      // „API reachable, no admin PIN set“ and offered a setup that then 404'd
      // (#632). Against the web adapter the path answers no JSON and the dev
      // editor degrades to its local login. To log in against the real vault set
      // AURA_DEV_VAULT=1 (through the web extension, `<web>/aura/api/aura`), or
      // point .iobroker-url at Aura's own port 8095 while it still has one.
      // Short timeouts so a dead target fails fast instead of hanging the login page.
      '/api/aura': {
        target: proxyTarget,
        changeOrigin: true,
        secure: false,
        timeout: 4000,
        proxyTimeout: 4000,
        ...(devVault ? { rewrite: (p: string) => `/aura${p}` } : {}),
      },
      // Files of adapters: the manifests and modules of ioBroker web components
      // (common.webComponents) and adapter graphics. The web adapter and Aura's
      // own server both answer /adapter/<name>/… from the file storage.
      '/adapter/': {
        target: proxyTarget,
        changeOrigin: true,
        secure: false,
      },
    },
  },
  build: {
    outDir: 'www',
    // Split heavy libs into separate chunks so the browser can download them in
    // parallel and so a code change in one widget does not bust caches for the
    // whole vendor bundle. Keeps initial payload smaller for slow mobile/VPN
    // clients.
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('/echarts/') || id.includes('/echarts-for-react/') || id.includes('/zrender/')) return 'echarts';
          if (id.includes('/recharts/') || id.includes('/d3-')) return 'recharts';
          if (id.includes('/leaflet/') || id.includes('/react-leaflet/') || id.includes('/@react-leaflet/')) return 'leaflet';
          if (id.includes('/react-grid-layout/') || id.includes('/react-resizable/') || id.includes('/react-draggable/')) return 'grid';
          if (id.includes('/ical.js/')) return 'ical';
          if (id.includes('/dompurify/')) return 'dompurify';
          if (id.includes('/lucide-react/')) return 'lucide';
          if (id.includes('/react-router') || id.includes('/@remix-run/')) return 'router';
          if (id.includes('/react-dom/') || id.includes('/scheduler/')) return 'react-dom';
          if (id.includes('/react/') || id.includes('/zustand/')) return 'react';
          return undefined;
        },
      },
    },
    // Raise the chunk-size warning threshold a bit since echarts on its own is
    // already ~700 KB — splitting more aggressively would just churn requests.
    chunkSizeWarningLimit: 900,
  },
});
