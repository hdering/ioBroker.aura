// A search that only matches states of inactive instances explains the empty list:
// "Keine Ergebnisse" plus the hit count, the instance names and a button that reveals them.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/dp-picker-inactive-hint.mjs
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${ok || !detail ? '' : ` — ${detail}`}`);
};
const eq = (name, got, want) =>
    check(
        name,
        JSON.stringify(got) === JSON.stringify(want),
        `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    );

const stateRow = (id, type = 'string') => ({
    id,
    value: { _id: id, type: 'state', common: { name: id, type, role: 'json', read: true } },
});
const instance = (id, enabled) => ({ id, value: { _id: id, type: 'instance', common: { enabled } } });
const VIEW = {
    state: [
        stateRow('test.0.a'),
        stateRow('openligadb.0.bl1.2026.allmatches'),
        stateRow('openligadb.0.bl1.2026.table'),
    ],
    // openligadb.0 exists but is not enabled → its states count as inactive.
    instance: [instance('system.adapter.test.0', true), instance('system.adapter.openligadb.0', false)],
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
await page.evaluate(() => localStorage.removeItem('aura-dp-picker-filters'));
await page.evaluate(() => window.__auraShot.unfoldSections());

const widget = {
    id: 'w-val',
    type: 'value',
    title: 'Wert',
    datapoint: '',
    gridPos: { x: 0, y: 0, w: 4, h: 3 },
    options: {},
};
await page.evaluate(
    ([w, v]) => {
        window.__auraShot.mockObjectView(v);
        window.__auraShot.writes(true);
        window.__auraShot.showWidgets([w], { editMode: true });
        window.__auraShot.setEditMode(true);
    },
    [widget, VIEW],
);
await page.locator('.aura-edit-chrome button').first().click();
await page.locator('button:text-is("Bearbeiten")').click();
const dlg = page.locator('.aura-widget-edit-modal');
await dlg.waitFor({ timeout: 10000 });
await page.waitForTimeout(300);

const picker = page.locator('.aura-dp-picker');
await dlg.locator('button[title="Aus ioBroker wählen"]').first().click();
await picker.waitFor({ timeout: 10000 });
await picker.getByText('test.0.a').first().waitFor({ timeout: 10000 });

const hint = picker.locator('[data-testid="dp-picker-inactive-hits"]');
const search = picker.locator('input[type="text"], input:not([type])').first();

// 1. A search that hits an active state shows no hint.
await search.fill('test.0');
await page.waitForTimeout(200);
eq('no hint while active rows match', await hint.count(), 0);

// 2. A search that only hits the disabled instance explains itself.
await search.fill('openligadb.0.BL1.2026.allmatches');
await page.waitForTimeout(200);
eq('empty list shows the hint', await hint.count(), 1);
const text = (await hint.textContent()) ?? '';
check('hint names count and instance', text.includes('1 Treffer') && text.includes('openligadb.0'), text);

// 3. The button reveals the inactive state.
await hint.locator('button').click();
await page.waitForTimeout(200);
eq('hint gone after reveal', await hint.count(), 0);
check(
    'inactive state now listed',
    (await picker.getByText('openligadb.0.bl1.2026.allmatches').count()) > 0,
    'row not shown',
);

eq('no page errors', pageErrors, []);
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
