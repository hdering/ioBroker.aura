// A dev-server page with the editor open and a real object dump, for the tests of the page
// assistant (recipe-room-ui.mjs, recipe-update-ui.mjs). Nothing is written to ioBroker.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.AURA_BASE ?? 'http://127.0.0.1:5231';

/**
 * `also`: matches further object ids to serve besides the devices of the rooms.
 * `before`: prepares the page (routes, init scripts) before it loads.
 */
export async function openEditor(dump, also = /^$/, before = undefined) {
    const objects = JSON.parse(readFileSync(join(dump, 'objects.json'), 'utf8'));
    const roots = new Set(
        Object.values(objects)
            .filter((o) => o.type === 'enum')
            .flatMap((o) => o.common?.members ?? [])
            .map((m) => m.split('.').slice(0, 3).join('.')),
    );
    const view = {};
    for (const [id, value] of Object.entries(objects)) {
        if (value.type === 'enum' || roots.has(id.split('.').slice(0, 3).join('.')) || also.test(id)) {
            (view[value.type] ??= []).push({ id, value });
        }
    }

    const browser = await chromium.launch();
    const page = await (await browser.newContext({ viewport: { width: 2000, height: 1200 } })).newPage();
    // The checks look modules up by their loaded URL; the browser keeps 250 entries otherwise.
    await page.addInitScript(() => performance.setResourceTimingBufferSize(5000));
    await before?.(page);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const tab = { id: 't', name: 'Start', slug: 'start', widgets: [] };
    const layout = {
        id: 'l',
        name: 'Haus',
        slug: 'haus',
        activeSectionId: 's',
        sections: [{ id: 's', name: 'Main', slug: 'main', activeTabId: 't', tabs: [tab] }],
    };
    const boot = () => page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await boot();
    await page.evaluate(() =>
        localStorage.setItem('aura-auth', JSON.stringify({ state: { sessionActive: true }, version: 0 })),
    );
    await boot();
    await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 60000 });
    await page.evaluate(
        ({ view, layout }) => {
            const s = window.__auraShot;
            s.mockObjectView(view);
            s.captureWrites(true);
            s.setFrontend({ fontScale: 1.3, gridSnapX: 10, gridGap: 8 });
            s.seed({ layouts: [layout] });
            window.location.hash = '#/admin/editor';
        },
        { view, layout },
    );

    return { browser, page, errors };
}
