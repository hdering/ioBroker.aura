// Condition effects on tabs and section entries (#1065).
//
//   AURA_BASE=http://127.0.0.1:5247 node tools/tests/nav-cond-effects.mjs
//
// A tab button and a section entry take the card effects (glow, shake besides
// pulse / blink / ring) and an effect of their own on the label and the icon —
// the same set a widget's title and icon have, minus the flash (an entry has no
// value of its own). Runs offline, values via mock().
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};

const rule = (extra) => ({
    id: `c-${Math.random().toString(36).slice(2)}`,
    logic: 'AND',
    clauses: [{ datapoint: 'demo.0.alarm', operator: '==', value: 'true' }],
    style: {},
    ...extra,
});
const tab = (id, name, extra = {}) => ({ id, name, slug: id, icon: 'mdi:fan', widgets: [], ...extra });

const layouts = (editMode) => [
    {
        id: 'l1',
        name: 'Test',
        slug: 'test',
        activeSectionId: 's-home',
        sections: [
            {
                id: 's-home',
                name: 'Home',
                slug: 'home',
                icon: 'mdi:home',
                activeTabId: 't-main',
                tabs: [
                    tab('t-main', 'Start'),
                    tab('t-fan', 'Lüfter', {
                        conditions: [
                            rule({
                                effect: 'glow',
                                style: { ringColor: 'rgb(255, 0, 0)' },
                                elements: {
                                    icon: { effect: 'spin', effectSpeed: 'dp', effectSpeedDp: 'demo.0.level' },
                                    title: { effect: 'altText', effectText: 'fertig!' },
                                },
                            }),
                        ],
                    }),
                    tab('t-alarm', 'Alarm', {
                        conditions: [
                            rule({
                                effect: 'shake',
                                effectSpeed: 'fast',
                                elements: { title: { effect: 'colorBlink', effectColor: 'rgb(0, 200, 0)' } },
                            }),
                        ],
                    }),
                ],
            },
            {
                id: 's-win',
                name: 'Fenster',
                slug: 'fenster',
                icon: 'mdi:window-open',
                activeTabId: 't-win',
                tabs: [tab('t-win', 'Fenster')],
                conditions: [
                    rule({
                        effect: 'glow',
                        elements: { title: { effect: 'heartbeat' }, icon: { effect: 'highlight' } },
                    }),
                ],
            },
        ],
    },
];

const browser = await chromium.launch();
const pageErrors = [];

async function open(editMode = false) {
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 700 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
    await page.evaluate(
        ([ls, edit]) => {
            const vals = { 'demo.0.alarm': true, 'demo.0.level': 100 };
            window.__auraShot.mockServerState(vals);
            window.__auraShot.mock(vals);
            window.__auraShot.setFrontend({ layoutDrawerEnabled: true, layoutDrawerPlacement: 'top' });
            window.__auraShot.seed({ layouts: ls, activeLayoutId: 'l1', editMode: edit });
        },
        [layouts(editMode), editMode],
    );
    await page.locator('.aura-tab-btn', { hasText: 'Alarm' }).waitFor({ timeout: 30000 });
    await page.waitForTimeout(800);
    return page;
}

const cs = (loc, pseudo = null) =>
    loc.first().evaluate((el, p) => {
        const s = getComputedStyle(el, p);
        return {
            name: s.animationName,
            dur: s.animationDuration,
            shadow: s.boxShadow,
            content: s.content,
            color: s.getPropertyValue('--aura-fx-color').trim(),
            bg: s.backgroundImage,
            cls: el.className,
        };
    }, pseudo);

{
    const page = await open();
    const fan = page.locator('.aura-tab-btn', { hasText: 'Lüfter' });
    let st = await cs(fan);
    check('tab glow: class', st.cls.includes('aura-cond-glow'), st.cls);
    st = await cs(fan, '::after');
    check('tab glow: halo in the ring colour', st.shadow.includes('255, 0, 0'), st.shadow);
    st = await cs(fan.locator('[data-aura-nav-icon="tab"]'));
    check(
        'tab icon: spins at dp speed (level 100 = 0.8s)',
        st.name === 'auraCondSpin' && st.dur === '0.8s',
        JSON.stringify(st),
    );
    st = await cs(fan.locator('.aura-tab-label'), '::after');
    check(
        'tab label: alternating text',
        st.content === '"fertig!"' && st.name === 'auraCondAltTextB',
        JSON.stringify(st),
    );

    const alarm = page.locator('.aura-tab-btn', { hasText: 'Alarm' });
    st = await cs(alarm);
    check('tab shake: fast = 1s', st.name === 'auraCondCardShake' && st.dur === '1s', JSON.stringify(st));
    st = await cs(alarm.locator('.aura-tab-label'));
    check(
        'tab label: colour change',
        st.name === 'auraCondColorBlink' && st.color === 'rgb(0, 200, 0)',
        JSON.stringify(st),
    );

    const win = page.locator('.aura-section-bar button', { hasText: 'Fenster' });
    st = await cs(win);
    check('section glow: class', st.cls.includes('aura-cond-glow'), st.cls);
    st = await cs(win.locator('span.truncate'));
    check('section label: heartbeat', st.name === 'auraCondHeartbeat', st.name);
    st = await cs(win.locator('[data-aura-nav-icon="section"]'));
    check('section icon: highlight', st.bg.includes('linear-gradient'), st.bg);

    await page.evaluate(() => window.__auraShot.mock({ 'demo.0.level': 0 }));
    await page.waitForTimeout(400);
    const play = await fan
        .locator('[data-aura-nav-icon="tab"]')
        .first()
        .evaluate((el) => getComputedStyle(el).animationPlayState);
    check('tab icon: level 0 stops it', play === 'paused', play);
    await page.screenshot({ path: 'tools/tests/out/nav-cond-effects.png' });
    await page.context().close();
}

// ── editor: a section's rule offers the card effects and label / icon effects ──
// (tab rules share the very same ConditionEditor with context "tab")
{
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${BASE}/?shot=1#/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.evaluate(() =>
        localStorage.setItem('aura-auth', JSON.stringify({ state: { sessionActive: true }, version: 0 })),
    );
    await page.goto(`${BASE}/?shot=1#/admin/editor`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
    // The dev server has no vault: any PIN is taken.
    const pin = page.locator('input[placeholder="PIN"]');
    if (
        await pin
            .waitFor({ timeout: 8000 })
            .then(() => true)
            .catch(() => false)
    ) {
        await pin.fill('1234');
        await page.locator('button:has-text("Einloggen")').click();
    }
    await page.locator('text=Dashboard-Editor').first().click();
    await page.evaluate((ls) => {
        window.__auraShot.mock({});
        window.__auraShot.seed({ layouts: ls, activeLayoutId: 'l1' });
    }, layouts(false));
    await page.waitForTimeout(800);
    await page.locator('button[title="Marker"]').nth(1).click({ timeout: 15000 });
    await page.locator('button:has-text("Bedingungen")').first().click();
    const card = page.locator('.aura-effect-select').first();
    await card.waitFor({ timeout: 10000 });
    const opts = await card.locator('option').evaluateAll((os) => os.map((o) => o.value));
    check('editor: section offers glow and shake', opts.includes('glow') && opts.includes('shake'), opts.join(','));
    // A block with a stored effect starts open: [card, label, icon].
    check(
        'editor: label block is called "Beschriftung"',
        (await page.locator('button:has-text("Beschriftung")').count()) > 0,
    );
    const label = page.locator('.aura-effect-select').nth(1);
    await label.waitFor({ timeout: 5000 });
    const lopts = await label.locator('option').evaluateAll((os) => os.map((o) => [o.value, o.disabled]));
    const has = (v) => lopts.find(([x]) => x === v);
    check('editor: label shows the stored heartbeat', (await label.inputValue()) === 'heartbeat');
    check('editor: label offers the alternating text', has('altText') && !has('altText')[1], JSON.stringify(lopts));
    check('editor: no flash on a section', !has('flash'), JSON.stringify(lopts));
    const iconOpts = await page
        .locator('.aura-effect-select')
        .nth(2)
        .locator('option[value="altText"]')
        .evaluate((o) => o.disabled);
    check('editor: icon has the alternating text greyed out', iconOpts);
    await page.screenshot({ path: 'tools/tests/out/nav-cond-effects-editor.png' });
    await ctx.close();
}

check('no page error', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
