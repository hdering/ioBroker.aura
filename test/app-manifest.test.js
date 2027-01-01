'use strict';

/**
 * Manifest per start page (#1149): lib/appManifest.js and its delivery by serveStatic.
 *
 *   node test/app-manifest.test.js
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { inlineTouchIcon, appManifest, appHead, appName } = require('../lib/appManifest');

// ── Stub @iobroker/adapter-core before main.js pulls it in ────────────────────
class FakeAdapter {
    constructor(options) {
        this.name = options.name;
        this.namespace = 'aura.0';
        this.log = { info() {}, warn() {}, error() {}, debug() {} };
    }
    on() {}
}
const corePath = require.resolve('@iobroker/adapter-core');
require.cache[corePath] = {
    id: corePath,
    filename: corePath,
    loaded: true,
    exports: { Adapter: FakeAdapter },
};
const { sanitizeClientId, serveStatic } = require('../main.js');

const base = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/manifest.webmanifest'), 'utf8'));
const build = (search) => appManifest(base, search, sanitizeClientId);

// Nothing asked for: installed apps keep their identity.
assert.strictEqual(build(''), base);
assert.strictEqual(build('?name=X'), base);

const admin = build('?start=%2Fadmin&name=Aura+Admin');
assert.strictEqual(admin.start_url, './?start=%2Fadmin');
assert.strictEqual(admin.id, admin.start_url);
assert.strictEqual(admin.short_name, 'Aura Admin');
assert.strictEqual(admin.scope, './');
for (const icon of admin.icons) {
    assert.match(icon.src, /^icon-admin-/);
    assert.ok(fs.existsSync(path.join(__dirname, '../public', icon.src)), icon.src);
}

const view = build('?start=/view/tablet/s/flur&client=Flur+Tablet&name=Flur');
assert.strictEqual(view.start_url, './?client=flur-tablet&start=%2Fview%2Ftablet%2Fs%2Fflur');
assert.strictEqual(view.name, 'Flur');
assert.deepStrictEqual(view.icons, base.icons);

const client = build('?client=flur');
assert.strictEqual(client.start_url, './?client=flur');
assert.strictEqual(client.name, base.name);

// Only Aura's own pages can be a start page.
for (const bad of ['//evil.example', 'https://evil.example', '/admin/../x', '/view/a?b', '/view/', '/tab/x']) {
    assert.strictEqual(build(`?start=${encodeURIComponent(bad)}`), base, bad);
}
assert.strictEqual(build(`?start=/view/a&name=${'x'.repeat(500)}`).name.length, 60);

// The page itself carries name, icon and manifest: iPadOS reads the delivered HTML only.
const index = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
assert.strictEqual(appHead(index, '', ''), index);
const adminPage = appHead(index, '?client=ipad&start=/admin', appName('/admin', null));
assert.ok(adminPage.includes('href="./manifest.webmanifest?start=%2Fadmin&amp;name=Aura+Admin&amp;client=ipad"'));
assert.ok(adminPage.includes('sizes="180x180" href="./apple-touch-icon-admin.png"'));
assert.ok(adminPage.includes('name="apple-mobile-web-app-title" content="Aura Admin"'));
assert.ok(adminPage.includes('<title>Aura Admin</title>'));
const dashboard = JSON.stringify({
    state: { layouts: [{ slug: 'tablet', name: 'A "$&" <b>', sections: [{ slug: 'flur', name: 'Flur' }] }] },
});
assert.strictEqual(appName('/view/tablet/s/flur', dashboard), 'Flur');
assert.strictEqual(appName('/view/nope', dashboard), '');
assert.strictEqual(appName('/view/tablet', null), '');
const viewPage = appHead(index, '?start=/view/tablet', appName('/view/tablet', dashboard));
assert.ok(viewPage.includes('app-title" content="A &quot;$&amp;&quot; &lt;b&gt;"'));
assert.ok(viewPage.includes('href="/apple-touch-icon.png"'));

// An iPad does not get hold of the icon file: it is part of the page.
const icon = (html) => /rel="apple-touch-icon"[^>]* href="([^"]*)"/.exec(html)[1];
assert.strictEqual(icon(inlineTouchIcon(index, (f) => `data:${f}`)), 'data:apple-touch-icon.png');
assert.strictEqual(icon(inlineTouchIcon(adminPage, (f) => `data:${f}`)), 'data:apple-touch-icon-admin.png');
assert.strictEqual(
    inlineTouchIcon(index, () => null),
    index,
);

// Delivery: the query decides, the plain file stays the file.
const serve = (search, method = 'GET') =>
    new Promise((resolve) => {
        const res = {
            writeHead: (status, headers) => Object.assign(res, { status, headers }),
            end: (body) => resolve({ status: res.status, headers: res.headers, body: body ? String(body) : '' }),
        };
        serveStatic('/manifest.webmanifest', res, 'h', false, '', 'aura.0', '/aura/', search, method);
    });

(async () => {
    const plain = await serve('');
    assert.strictEqual(JSON.parse(plain.body).start_url, './');
    const own = await serve('?start=/admin&name=Aura+Admin');
    assert.strictEqual(own.status, 200);
    assert.strictEqual(own.headers['Content-Type'], 'application/manifest+json');
    assert.strictEqual(JSON.parse(own.body).start_url, './?start=%2Fadmin');
    assert.strictEqual((await serve('?start=/admin', 'HEAD')).body, '');
    console.log('app-manifest: all passed');
    process.exit(0);
})().catch((err) => {
    console.error(err);
    process.exit(1);
});
