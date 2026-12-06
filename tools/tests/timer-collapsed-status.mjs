// Time switch folded (#1075): the status entries in the header (next switching
// with a clock, target state as a chip) render in the folded header only, say
// "Pausiert" with the master switch off and show the hand after a manual change;
// a new timer gets them on its first mount, and the header editor offers
// "Schaltstatus einfügen" when they are missing. The folded card stays one row.
// The load migration runs end to end (stored config read at boot) and in header-items-logic.mjs.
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

// The stored entries, as migration / creation / the editor button write them.
const STATUS = [
    { id: 'hi-timer-next', source: 'widget', widgetValue: 'timer:next', slot: 'r1-right', show: 'collapsed' },
    {
        id: 'hi-timer-target',
        source: 'widget',
        widgetValue: 'timer:target',
        slot: 'r1-right',
        show: 'collapsed',
        chip: true,
    },
];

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
            timerStatusSeeded: true,
            headerItems: STATUS,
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
const statesFor = (w, targetVal, base = w.options.stateBaseId) => ({
    [w.options.targetDp]: { val: targetVal, lc: now - 3600000 },
    [`${base}.lastRun`]: run('on', targetVal, now - 3600000),
    [`${base}.nextRun`]: run('off', !targetVal, nextTs),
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
const opts = (page, id) => page.evaluate((wid) => window.__auraShot.widgetOptions(wid), id);

// 1. The entries: next switching + target chip in the folded header, one row tall.
{
    const w = timer('Flurlicht', 'demo.flur.licht');
    const plain = timer('Ohne Status', 'demo.x', { headerItems: [] });
    const { page, ctx } = await open([w, plain], { ...statesFor(w, true), ...statesFor(plain, true) });
    const next = await itemText(page, w.id, 'hi-timer-next');
    const target = await itemText(page, w.id, 'hi-timer-target');
    check('next switching in the folded header', next === `${hm(nextTs)} → Aus`, next);
    check(
        'next switching has the clock',
        (await item(page, w.id, 'hi-timer-next').locator('.aura-header-item-icon').count()) === 1,
    );
    check('target state chip "Ein"', target === 'Ein', target);
    check(
        'target chip is a pill',
        (await item(page, w.id, 'hi-timer-target').first().getAttribute('class'))?.includes('aura-header-item-chip'),
    );
    const hW = (await card(page, w.id).boundingBox())?.height ?? 0;
    const hPlain = (await card(page, plain.id).boundingBox())?.height ?? 0;
    check('folded height unchanged by the status', hW > 0 && Math.abs(hW - hPlain) < 1, `${hW} vs ${hPlain}`);
    check('deleted entries: nothing shown', (await card(page, plain.id).locator('[data-header-item]').count()) === 0);
    // Expanded: the entries are folded-only — the body draws its own chip.
    await card(page, w.id).locator('[data-collapsed-header]').click();
    await page.waitForTimeout(500);
    check('expanded: entries hidden', (await card(page, w.id).locator('[data-header-item^="hi-timer"]').count()) === 0);
    check('expanded: body chip still there', (await card(page, w.id).locator('.aura-timer-state').count()) === 1);
    await ctx.close();
}

// 2. States: master off, manual change, own text variable, numeric target.
{
    const c = timer('Pausiert', 'demo.c', { enabled: false });
    const d = timer('Von Hand', 'demo.d');
    const e = timer('Eigene Werte', 'demo.e', {
        headerItems: [{ id: 'own', source: 'text', text: 'L: {timerLast}', slot: 'r1-right', show: 'collapsed' }],
    });
    const f = timer('Heizung', 'demo.f', { value: '21' });
    const states = {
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
    const { page, ctx } = await open([c, d, e, f], states, { width: 700, height: 900 });
    check(
        'master off: "Pausiert"',
        (await itemText(page, c.id, 'hi-timer-next')) === 'Pausiert',
        await itemText(page, c.id, 'hi-timer-next'),
    );
    check('manual change: chip "Aus"', (await itemText(page, d.id, 'hi-timer-target')) === 'Aus');
    check(
        'manual change: hand symbol',
        (await item(page, d.id, 'hi-timer-target').locator('.aura-header-item-icon').count()) === 1,
    );
    const own = await itemText(page, e.id, 'own');
    check('own text variable {timerLast}', !!own && own.startsWith('L: ') && own.endsWith('→ Ein'), own);
    check(
        'numeric target',
        (await itemText(page, f.id, 'hi-timer-target')) === '21',
        await itemText(page, f.id, 'hi-timer-target'),
    );
    check(
        'numeric next',
        (await itemText(page, f.id, 'hi-timer-next')) === `${hm(nextTs)} → 17`,
        await itemText(page, f.id, 'hi-timer-next'),
    );
    await ctx.close();
}

// 3. A new timer (no stateBaseId yet) gets the entries on its first mount. New widgets
//    start open — a folded one has no body; the load migration covers that case.
{
    const w = timer('Neu', 'demo.new', {
        stateBaseId: undefined,
        timerStatusSeeded: undefined,
        headerItems: undefined,
        defaultCollapsed: false,
    });
    const { page, ctx } = await open([w], { 'demo.new': { val: true, lc: now - 3600000 } }, undefined, false);
    await page.waitForTimeout(500);
    const o = await opts(page, w.id);
    check(
        'new timer: entries written',
        JSON.stringify((o?.headerItems ?? []).map((i) => i.widgetValue)) === '["timer:next","timer:target"]',
        JSON.stringify(o?.headerItems),
    );
    check('new timer: marker set', o?.timerStatusSeeded === true);
    check('new timer: has a stateBaseId now', typeof o?.stateBaseId === 'string' && o.stateBaseId.length > 0);
    await ctx.close();
}

// 4. Header editor: "Schaltstatus einfügen" adds both entries, then steps back.
{
    const w = timer('Editor', 'demo.ed', { defaultCollapsed: false, headerItems: [] });
    const { page, ctx } = await open([w], statesFor(w, true), { width: 1100, height: 900 }, false);
    await page.evaluate(() => {
        window.__auraShot.setEditMode(true);
        window.__auraShot.unfoldSections();
    });
    await page.waitForTimeout(600);
    await card(page, w.id).hover();
    await card(page, w.id).locator('.aura-edit-chrome button').first().click();
    await page.locator('button:text-is("Bearbeiten")').click();
    const dlg = page.locator('.aura-widget-edit-modal');
    await dlg.waitFor({ timeout: 10000 });
    await page.waitForTimeout(600);
    const openBtn = dlg.locator('[data-header-items-open]');
    await openBtn.evaluate((b) => b.click());
    const editor = page.locator('[data-header-items-editor]');
    await editor.waitFor({ timeout: 5000 });
    const insert = editor.locator('[data-header-item-add-timer]');
    check('editor: offers "Schaltstatus einfügen"', (await insert.count()) === 1);
    check(
        'editor: no switch under visible fields',
        (await dlg.locator('[data-aura-vis-key="collapsedStatus"]').count()) === 0,
    );
    await insert.click();
    await page.waitForTimeout(400);
    const o = await opts(page, w.id);
    check(
        'editor: both entries added',
        JSON.stringify((o?.headerItems ?? []).map((i) => i.widgetValue)) === '["timer:next","timer:target"]',
        JSON.stringify(o?.headerItems),
    );
    check('editor: button steps back once they are there', (await insert.count()) === 0);
    await ctx.close();
}

// 5. "Cron centre": several folded timers on one tab — doc screenshot.
{
    const rows = [
        ['Flurlicht', 'demo.s1', true, {}],
        ['Gartenbewässerung', 'demo.s2', false, {}],
        ['Weihnachtsbeleuchtung', 'demo.s3', true, {}],
        ['Poolpumpe', 'demo.s4', false, { enabled: false }],
    ];
    const ws = rows.map(([title, dp, , o], i) => timer(title, dp, o, { x: 0, y: i * 3, w: 8, h: 8 }));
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
    const box = await item(page, ws[2].id, 'hi-timer-target').first().boundingBox();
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
    const x0 = Math.max(0, Math.min(...boxes.map((b) => b.x)) - 8);
    const y0 = Math.max(0, Math.min(...boxes.map((b) => b.y)) - 8);
    const x1 = Math.max(...boxes.map((b) => b.x + b.width)) + 8;
    const y1 = Math.max(...boxes.map((b) => b.y + b.height)) + 8;
    await page.screenshot({
        path: 'tools/tests/out/timer-collapsed-status.png',
        clip: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 },
    });
    await ctx.close();
}

// 6. Load migration end to end: a stored config without entries, read at boot.
{
    const layout = {
        id: 'l1',
        name: 'L',
        slug: 'l',
        activeSectionId: 's1',
        sections: [
            {
                id: 's1',
                name: 'S',
                slug: 's',
                activeTabId: 't1',
                tabs: [
                    {
                        id: 't1',
                        name: 'T',
                        slug: 't',
                        widgets: [
                            timer('Alt eingeklappt', 'demo.m', {
                                timerStatusSeeded: undefined,
                                headerItems: undefined,
                            }),
                            timer('Alt offen', 'demo.m', {
                                timerStatusSeeded: undefined,
                                headerItems: undefined,
                                defaultCollapsed: false,
                            }),
                        ],
                    },
                ],
            },
        ],
    };
    const [folded, openOne] = layout.sections[0].tabs[0].widgets;
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.addInitScript((l) => {
        localStorage.setItem(
            'aura-dashboard',
            JSON.stringify({ state: { layouts: [l], activeLayoutId: 'l1' }, version: 0 }),
        );
    }, layout);
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, null, { timeout: 90000 });
    await page.waitForTimeout(1500);
    const of = await opts(page, folded.id);
    const oo = await opts(page, openOne.id);
    check(
        'migration: stored folded timer gets both entries',
        JSON.stringify((of?.headerItems ?? []).map((i) => i.widgetValue)) === '["timer:next","timer:target"]',
        JSON.stringify(of?.headerItems),
    );
    check('migration: marker set', of?.timerStatusSeeded === true);
    check('migration: open timer untouched', oo?.headerItems === undefined && oo?.timerStatusSeeded === undefined);
    await ctx.close();
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\ntimer-collapsed-status: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
