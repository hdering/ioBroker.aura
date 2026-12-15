// Verifies Admin › Schaltzentrale (issue #1096 phase 3).
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/admin-automations.mjs
//
// Checked: the released scripts come from config.automations, all scripts from the object view;
// releasing, naming and un-releasing a script writes config.automations (debounced, ack=true);
// "+ Zeitschaltuhr" adds an item and opens the editor with the real timer widget, which stamps its
// stateBaseId into the stored item; the item list and its delete (two steps); "+ Countdown" too;
// nothing in the editor saves the dashboard keys.
// Backend replies come from the harness, writes are captured (captureWrites).
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const NS = 'aura.0';
const STATE = `${NS}.config.automations`;

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 60000 });
// An admin session, as the other admin UI tests set it; the reload makes the auth store read it.
await page.evaluate(() =>
    localStorage.setItem('aura-auth', JSON.stringify({ state: { sessionActive: true }, version: 0 })),
);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 60000 });
await page.evaluate(
    ({ STATE }) => {
        const a = window.__auraShot;
        a.captureWrites(true);
        a.mockServerState({ [STATE]: JSON.stringify({ scripts: [{ id: 'script.js.common.Rollo' }], items: [] }) });
        const script = (id, name, enabled) => ({
            id,
            value: { _id: id, type: 'script', common: { name, enabled, engineType: 'Javascript/js' } },
        });
        a.mockObjectView({
            script: [
                script('script.js.common.Rollo', 'Rollläden nach Sonne', true),
                script('script.js.Heizung', 'Heizung bei offenem Fenster', false),
            ],
        });
    },
    { STATE },
);
await page.evaluate(() => {
    location.hash = '#/admin/automations';
});
await page.waitForSelector('[data-testid="automation-script"]', { timeout: 30000 });

const lastConfig = async () => {
    const w = (await page.evaluate(() => window.__auraShot.writes())).filter((x) => x.id === STATE);
    return w.length ? JSON.parse(String(w[w.length - 1].val)) : null;
};
const waitSave = () => page.waitForTimeout(900);

const scriptRows = page.locator('[data-testid="automation-script"]');
check('every script listed', (await scriptRows.count()) === 2, `${await scriptRows.count()}`);
const rollo = scriptRows.filter({ hasText: 'Rollläden' });
const heizung = scriptRows.filter({ hasText: 'Heizung' });
check('released script ticked', await rollo.locator('[data-testid="automation-script-toggle"]').isChecked());
check('stopped script marked', (await heizung.textContent()).includes('gestoppt'));

await page.evaluate(() => window.__auraShot.writes(true));
await heizung.locator('[data-testid="automation-script-toggle"]').click();
await waitSave();
let cfg = await lastConfig();
check(
    'releasing writes config.automations',
    JSON.stringify(cfg?.scripts) === JSON.stringify([{ id: 'script.js.common.Rollo' }, { id: 'script.js.Heizung' }]),
    JSON.stringify(cfg),
);

await rollo.locator('[data-testid="automation-script-name"]').fill('Rollos');
await waitSave();
cfg = await lastConfig();
check('own name stored', cfg?.scripts?.[0]?.name === 'Rollos', JSON.stringify(cfg?.scripts));
const writesCount = (await page.evaluate(() => window.__auraShot.writes())).filter((x) => x.id === STATE).length;
check('typing a name is one write, not one per key', writesCount <= 2, `${writesCount}`);

await page.evaluate(() => window.__auraShot.writes(true));
await rollo.locator('[data-testid="automation-script-toggle"]').click();
await waitSave();
cfg = await lastConfig();
check(
    'un-releasing removes it',
    cfg?.scripts?.length === 1 && cfg.scripts[0].id === 'script.js.Heizung',
    JSON.stringify(cfg),
);

await page.locator('[data-testid="automation-script-search"]').fill('heiz');
check('search narrows the list', (await scriptRows.count()) === 1);
await page.locator('[data-testid="automation-script-search"]').fill('');

// ── Timer without a widget ────────────────────────────────────────────────
await page.evaluate(() => window.__auraShot.writes(true));
await page.locator('[data-testid="automation-add-timer"]').click();
await page.waitForSelector('[data-testid="automation-editor"]', { timeout: 10000 });
const widgetBox = page.locator('[data-testid="automation-editor-widget"]');
check(
    'editor shows the timer widget',
    (await widgetBox.textContent()).length > 0,
    (await widgetBox.textContent()).slice(0, 80),
);
await page.locator('[data-testid="automation-item-title"]').fill('Terrasse abends');
await waitSave();
cfg = await lastConfig();
const timer = cfg?.items?.[0];
check(
    'timer item stored with title',
    timer?.type === 'timer' && timer?.title === 'Terrasse abends',
    JSON.stringify(timer),
);
check(
    'timer widget stamped its stateBaseId into the item',
    typeof timer?.options?.stateBaseId === 'string' && timer.options.stateBaseId.startsWith(`${NS}.timers.`),
    JSON.stringify(timer?.options),
);
const dashboardWrites = (await page.evaluate(() => window.__auraShot.writes())).filter((x) =>
    /config\.(dashboard|group-defs|popup-config)$/.test(x.id),
);
check('nothing saved the dashboard', dashboardWrites.length === 0, JSON.stringify(dashboardWrites.map((x) => x.id)));

await page.keyboard.press('Escape');
await page.waitForSelector('[data-testid="automation-editor"]', { state: 'detached', timeout: 5000 }).catch(() => {});
const items = page.locator('[data-testid="automation-item"]');
check(
    'item listed after closing',
    (await items.count()) === 1 && (await items.first().textContent()).includes('Terrasse abends'),
);

await page.locator('[data-testid="automation-add-countdown"]').click();
await page.waitForSelector('[data-testid="automation-editor"]', { timeout: 10000 });
await page.keyboard.press('Escape');
await waitSave();
cfg = await lastConfig();
check(
    'countdown item stored',
    cfg?.items?.length === 2 && cfg.items[1].type === 'countdown',
    JSON.stringify(cfg?.items?.map((i) => i.type)),
);

await page.evaluate(() => window.__auraShot.writes(true));
await items.first().locator('[data-testid="automation-item-delete"]').click();
check(
    'delete asks first',
    (await items.first().locator('[data-testid="automation-item-delete-confirm"]').count()) === 1,
);
await items.first().locator('[data-testid="automation-item-delete-confirm"]').click();
await waitSave();
cfg = await lastConfig();
check(
    'delete removes the item',
    cfg?.items?.length === 1 && cfg.items[0].type === 'countdown',
    JSON.stringify(cfg?.items),
);

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\nadmin-automations: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
