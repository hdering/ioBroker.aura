// Time switch folded (#1075): the folded header shows the next switching and the
// target state without any header items configured, follows showNextRun /
// showTargetState / collapsedStatus, says "Pausiert" with the master switch
// off, steps back for timer values of the user's own — and stays one row tall.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/timer-collapsed-status.mjs
//
// Runs through the screenshot harness (`?shot=1`): states are mocked, nothing is written.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
mkdirSync('tools/tests/out', { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};

const ALL = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const now = Date.now();
const run = (eventId, value, ts) => JSON.stringify({ ts, eventId, label: null, value, source: 'event' });
const hm = (ts) => {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
// Same day as now, so the header shows a bare time (no "morgen") unless it is late evening.
const nextTs = now + 5 * 60000;

let seq = 0;
const timer = (title, target, options = {}, gridPos) => {
    const n = ++seq;
    return {
        id: `tc-${n}`,
        type: 'timer',
        title,
        datapoint: '',
        gridPos: gridPos ?? { x: 0, y: (n - 1) * 3, w: 8, h: 8 },
        options: {
            defaultCollapsed: true,
            stateBaseId: `aura.0.timers.tc${n}`,
            targetDp: target,
            value: 'true',
            events: [
                {
                    id: 'on',
                    enabled: true,
                    weekdays: ALL,
                    trigger: { kind: 'time', hour: 7, minute: 0 },
                    value: 'true',
                },
                {
                    id: 'off',
                    enabled: true,
                    weekdays: ALL,
                    trigger: { kind: 'time', hour: 22, minute: 0 },
                    value: 'false',
                },
            ],
            ...options,
        },
    };
};
const statesFor = (w, targetVal, extra = {}) => ({
    [w.options.targetDp]: { val: targetVal, lc: now - 3600000 },
    [`${w.options.stateBaseId}.lastRun`]: run('on', targetVal, now - 3600000),
    [`${w.options.stateBaseId}.nextRun`]: run('off', !targetVal, nextTs),
    ...extra,
});

const browser = await chromium.launch();
const pageErrors = [];

async function open(widgets, states, viewport = { width: 700, height: 600 }, folded = true) {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 90000 });
    await page.evaluate(
        ([ws, st]) => {
            const s = window.__auraShot;
            s.captureWrites(true);
            s.mockServerState(st);
            s.mock(st);
            s.showWidgets(ws);
        },
        [widgets, states],
    );
    await page
        .locator(folded ? '[data-collapsed-header]' : '[data-aura-widget]')
        .first()
        .waitFor({ timeout: 15000 });
    await page.waitForTimeout(700);
    return { page, ctx };
}
const card = (page, id) => page.locator(`[data-aura-widget="${id}"]`).first();
const item = (page, id, itemId) => card(page, id).locator(`[data-header-item="${itemId}"]`);
const itemText = async (page, id, itemId) =>
    (await item(page, id, itemId).count()) ? (await item(page, id, itemId).first().innerText()).trim() : null;

// 1. Defaults: next switching + target chip in the folded header, one row tall.
{
    const w = timer('Flurlicht', 'demo.flur.licht');
    const plain = timer('Ohne Status', 'demo.x', { collapsedStatus: false });
    const { page, ctx } = await open([w, plain], { ...statesFor(w, true), ...statesFor(plain, true) });
    const next = await itemText(page, w.id, 'timer-auto-next');
    const target = await itemText(page, w.id, 'timer-auto-target');
    check('next switching in the folded header', next === `${hm(nextTs)} → Aus`, next);
    check('target state chip "Ein"', target === 'Ein', target);
    check(
        'target chip is a pill',
        (await item(page, w.id, 'timer-auto-target').first().getAttribute('class'))?.includes('aura-header-item-chip'),
    );
    const hW = (await card(page, w.id).boundingBox())?.height ?? 0;
    const hPlain = (await card(page, plain.id).boundingBox())?.height ?? 0;
    check('folded height unchanged by the status', hW > 0 && Math.abs(hW - hPlain) < 1, `${hW} vs ${hPlain}`);
    check('collapsedStatus false: no status', (await card(page, plain.id).locator('[data-header-item]').count()) === 0);
    // Expanded: the implicit items are folded-only — the body draws its own chip.
    await card(page, w.id).locator('[data-collapsed-header]').click();
    await page.waitForTimeout(500);
    check(
        'expanded: no implicit items',
        (await card(page, w.id).locator('[data-header-item^="timer-auto"]').count()) === 0,
    );
    check('expanded: body chip still there', (await card(page, w.id).locator('.aura-timer-state').count()) === 1);
    await ctx.close();
}

// 2. Options: showNextRun / showTargetState, master off, manual change, own items.
{
    const a = timer('Nur Zustand', 'demo.a', { showNextRun: false });
    const b = timer('Nur Nächste', 'demo.b', { showTargetState: false });
    const c = timer('Pausiert', 'demo.c', { enabled: false });
    const d = timer('Von Hand', 'demo.d');
    const e = timer('Eigene Werte', 'demo.e', {
        headerItems: [{ id: 'own', source: 'text', text: 'L: {timerLast}', slot: 'r1-right', show: 'collapsed' }],
    });
    const f = timer('Heizung', 'demo.f', { value: '21' });
    const states = {
        ...statesFor(a, true),
        ...statesFor(b, false),
        ...statesFor(c, true),
        ...statesFor(d, true),
        // Changed by hand a minute ago, after the timer's last write.
        'demo.d': { val: false, lc: now - 60000 },
        ...statesFor(e, true),
        'demo.f': { val: 21, lc: now - 3600000 },
        [`${f.options.stateBaseId}.nextRun`]: JSON.stringify({
            ts: nextTs,
            eventId: 'off',
            label: null,
            value: 17,
            source: 'event',
        }),
    };
    const { page, ctx } = await open([a, b, c, d, e, f], states, { width: 700, height: 900 });
    check('showNextRun false: no next', (await item(page, a.id, 'timer-auto-next').count()) === 0);
    check('showNextRun false: target stays', (await itemText(page, a.id, 'timer-auto-target')) === 'Ein');
    check('showTargetState false: no chip', (await item(page, b.id, 'timer-auto-target').count()) === 0);
    check(
        'showTargetState false: next stays',
        (await itemText(page, b.id, 'timer-auto-next')) === `${hm(nextTs)} → Ein`,
    );
    check(
        'master off: "Pausiert"',
        (await itemText(page, c.id, 'timer-auto-next')) === 'Pausiert',
        await itemText(page, c.id, 'timer-auto-next'),
    );
    check('manual change: chip "Aus"', (await itemText(page, d.id, 'timer-auto-target')) === 'Aus');
    check(
        'manual change: hand symbol',
        (await item(page, d.id, 'timer-auto-target').locator('.aura-header-item-icon').count()) === 1,
    );
    check(
        'own timer value replaces the implicit ones',
        (await card(page, e.id).locator('[data-header-item^="timer-auto"]').count()) === 0,
    );
    const own = await itemText(page, e.id, 'own');
    check('own text variable {timerLast}', !!own && own.startsWith('L: ') && own.endsWith('→ Ein'), own);
    check(
        'numeric target',
        (await itemText(page, f.id, 'timer-auto-target')) === '21',
        await itemText(page, f.id, 'timer-auto-target'),
    );
    check(
        'numeric next',
        (await itemText(page, f.id, 'timer-auto-next')) === `${hm(nextTs)} → 17`,
        await itemText(page, f.id, 'timer-auto-next'),
    );
    await ctx.close();
}

// 3. "Cron centre": several folded timers on one tab — doc screenshot.
{
    const rows = [
        ['Flurlicht', 'demo.s1', true, {}],
        ['Gartenbewässerung', 'demo.s2', false, {}],
        ['Weihnachtsbeleuchtung', 'demo.s3', true, {}],
        ['Poolpumpe', 'demo.s4', false, { enabled: false }],
    ];
    const ws = rows.map(([title, dp, , opts], i) => timer(title, dp, opts, { x: 0, y: i * 3, w: 8, h: 8 }));
    const offsets = [40, 135, 300, 60];
    const st = Object.assign(
        {},
        ...ws.map((w, i) => ({
            ...statesFor(w, rows[i][2]),
            [`${w.options.stateBaseId}.nextRun`]: run('off', !rows[i][2], now + offsets[i] * 60000),
        })),
    );
    const { page, ctx } = await open(ws, st, { width: 520, height: 330 });
    // Long titles still leave the chip whole: the title truncates first.
    const box = await item(page, ws[2].id, 'timer-auto-target').first().boundingBox();
    const cardBox = await card(page, ws[2].id).boundingBox();
    check('chip stays inside the card', !!box && !!cardBox && box.x + box.width <= cardBox.x + cardBox.width);
    // Doc screenshot: without the resolution badge / hint, cropped to the cards.
    await page.evaluate(() => {
        for (const el of document.querySelectorAll('body *')) {
            if (getComputedStyle(el).position === 'fixed' && /Auflösung/.test(el.textContent ?? ''))
                el.style.display = 'none';
        }
    });
    const boxes = await Promise.all(ws.map((w) => card(page, w.id).boundingBox()));
    const x0 = Math.min(...boxes.map((b) => b.x)) - 8;
    const y0 = Math.min(...boxes.map((b) => b.y)) - 8;
    const x1 = Math.max(...boxes.map((b) => b.x + b.width)) + 8;
    const y1 = Math.max(...boxes.map((b) => b.y + b.height)) + 8;
    await page.screenshot({
        path: 'tools/tests/out/timer-collapsed-status.png',
        clip: { x: Math.max(0, x0), y: Math.max(0, y0), width: x1 - Math.max(0, x0), height: y1 - Math.max(0, y0) },
    });
    await ctx.close();
}

// 4. Editor: the switch sits under the switching display, greyed out while the widget does not fold.
for (const folded of [false, true]) {
    const w = timer('Editor', 'demo.ed', { defaultCollapsed: folded });
    const { page, ctx } = await open([w], statesFor(w, true), { width: 1100, height: 900 }, false);
    await page.evaluate(() => {
        window.__auraShot.setEditMode(true);
        window.__auraShot.unfoldSections();
    });
    await page.waitForTimeout(600);
    await card(page, w.id).hover();
    await card(page, w.id).locator('.aura-edit-chrome button').first().click();
    await page.locator('button:text-is("Bearbeiten")').click();
    await page.waitForTimeout(900);
    const row = page.locator('.aura-widget-edit-modal [data-aura-vis-key="collapsedStatus"]');
    check(`editor (${folded ? 'folded' : 'open'}): switch present`, (await row.count()) === 1);
    const unavailable = (await row.getAttribute('data-aura-unavailable')) !== null;
    check(`editor (${folded ? 'folded' : 'open'}): ${folded ? 'usable' : 'greyed out'}`, unavailable === !folded);
    await ctx.close();
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\ntimer-collapsed-status: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
