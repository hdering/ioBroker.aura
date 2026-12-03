// Condition effects glow / spin / shake and their speed (#1065).
//
//   AURA_BASE=http://127.0.0.1:5247 node tools/tests/cond-effects.mjs
//
// Checks what the browser really computes: the card classes and their durations,
// the per-element animation a widget rule puts on the icon, and that the moving
// effects stop under prefers-reduced-motion while the glow stays.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};

const on = [{ datapoint: 'demo.0.fan', operator: 'active', value: '' }];
const widget = (id, x, cond) => ({
    id,
    type: 'switch',
    title: id,
    datapoint: 'demo.0.fan',
    gridPos: { x, y: 0, w: 6, h: 3 },
    options: { conditions: [{ id: `c-${id}`, logic: 'AND', clauses: on, style: {}, ...cond }] },
});

const WIDGETS = [
    widget('fx-glow', 0, {
        effect: 'glow',
        style: { ringColor: 'rgb(255, 0, 0)' },
        elements: { icon: { effect: 'spin', effectSpeed: 'fast' } },
    }),
    widget('fx-shake', 6, { effect: 'shake', effectSpeed: 'slow', elements: { title: { effect: 'glow' } } }),
    widget('fx-ring', 12, { effect: 'border', effectSpeed: 'fast' }),
    widget('fx-pulse', 18, { effect: 'pulse' }),
];

async function open(reducedMotion) {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 700 }, reducedMotion });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
    await page.evaluate(() => window.__auraShot.mock({ 'demo.0.fan': true }));
    await page.evaluate((w) => window.__auraShot.showWidgets(w), WIDGETS);
    await page.waitForTimeout(800);
    return page;
}

const style = (page, sel, pseudo = null) =>
    page
        .locator(sel)
        .first()
        .evaluate((el, p) => {
            const cs = getComputedStyle(el, p);
            return {
                name: cs.animationName,
                dur: cs.animationDuration,
                dir: cs.animationDirection,
                filter: cs.filter,
                shadow: cs.boxShadow,
                cls: el.className?.baseVal ?? el.className,
            };
        }, pseudo);

const browser = await chromium.launch();
const pageErrors = [];

// ── normal motion ──────────────────────────────────────────────────────────
{
    const page = await open('no-preference');
    const glowCard = await style(page, '.aura-widget-fx-glow');
    check('glow: card class', glowCard.cls.includes('aura-cond-glow'), glowCard.cls);
    const glowAfter = await style(page, '.aura-widget-fx-glow', '::after');
    check('glow: halo in the ring colour', glowAfter.shadow.includes('255, 0, 0'), glowAfter.shadow);

    const icon = await style(page, '.aura-widget-fx-glow .aura-widget-icon');
    check('icon spin: animation', icon.name === 'auraCondSpin', icon.name);
    check('icon spin: fast = 0.8s', icon.dur === '0.8s', icon.dur);

    const shake = await style(page, '.aura-widget-fx-shake');
    check('shake: card animation', shake.name === 'auraCondCardShake', shake.name);
    check('shake: slow = 4s', shake.dur === '4s', shake.dur);
    const title = await style(page, '.aura-widget-fx-shake .aura-widget-title');
    check('title glow: drop-shadow filter', title.filter.includes('drop-shadow'), title.filter);

    const ring = await style(page, '.aura-widget-fx-ring', '::after');
    check('border: ring pulses', ring.name === 'auraCondRingPulse', ring.name);
    check('border: fast = 0.8s', ring.dur === '0.8s', ring.dur);

    const pulse = await style(page, '.aura-widget-fx-pulse');
    check('pulse: card animation unchanged at normal speed', pulse.name === 'auraCondPulse' && pulse.dur === '2s');
    await page.screenshot({ path: 'tools/tests/out/cond-effects.png' });
    await page.context().close();
}

// ── reduced motion: movement stops, light stays ────────────────────────────
{
    const page = await open('reduce');
    const icon = await style(page, '.aura-widget-fx-glow .aura-widget-icon');
    check('reduced motion: icon does not spin', icon.name === 'none', icon.name);
    const shake = await style(page, '.aura-widget-fx-shake');
    check('reduced motion: card does not shake', shake.name === 'none', shake.name);
    const title = await style(page, '.aura-widget-fx-shake .aura-widget-title');
    check('reduced motion: glow stays', title.filter.includes('drop-shadow'), title.filter);
    const pulse = await style(page, '.aura-widget-fx-pulse');
    check('reduced motion: pulse stays', pulse.name === 'auraCondPulse', pulse.name);
    await page.context().close();
}

// ── speed from a datapoint: the icon follows the fan level ──────────────────
{
    const page = await open('no-preference');
    await page.evaluate(() => {
        window.__auraShot.mock({ 'demo.0.fan': true, 'demo.0.level': 100 });
        window.__auraShot.showWidgets([
            {
                id: 'fx-dp',
                type: 'switch',
                title: 'Lüfter',
                datapoint: 'demo.0.fan',
                gridPos: { x: 0, y: 0, w: 6, h: 3 },
                options: {
                    conditions: [
                        {
                            id: 'c-dp',
                            logic: 'AND',
                            clauses: [{ datapoint: 'demo.0.fan', operator: 'active', value: '' }],
                            style: {},
                            elements: {
                                icon: { effect: 'spin', effectSpeed: 'dp', effectSpeedDp: 'demo.0.level' },
                            },
                        },
                    ],
                },
            },
        ]);
    });
    await page.waitForTimeout(800);
    const icon = () =>
        page
            .locator('.aura-widget-fx-dp .aura-widget-icon')
            .first()
            .evaluate((el) => {
                const cs = getComputedStyle(el);
                return { name: cs.animationName, dur: cs.animationDuration, play: cs.animationPlayState };
            });
    let st = await icon();
    check('dp speed: level 100 = 0.8s', st.name === 'auraCondSpin' && st.dur === '0.8s', JSON.stringify(st));
    await page.evaluate(() => window.__auraShot.mock({ 'demo.0.level': 25 }));
    await page.waitForTimeout(400);
    st = await icon();
    check('dp speed: level 25 = 3.2s', st.dur === '3.2s', JSON.stringify(st));
    await page.evaluate(() => window.__auraShot.mock({ 'demo.0.level': 0 }));
    await page.waitForTimeout(400);
    st = await icon();
    check('dp speed: level 0 stops the fan', st.play === 'paused', JSON.stringify(st));
    await page.context().close();
}

// ── text effects on a widget's title (#1065) ─────────────────────────────────
{
    const page = await open('no-preference');
    const textWidget = (id, x, title, el, w = 6) => ({
        id,
        type: 'switch',
        title,
        datapoint: 'demo.0.level',
        gridPos: { x, y: 0, w, h: 3 },
        options: {
            conditions: [
                {
                    id: `c-${id}`,
                    logic: 'AND',
                    clauses: [{ datapoint: 'demo.0.fan', operator: 'active', value: '' }],
                    style: {},
                    elements: { title: el },
                },
            ],
        },
    });
    await page.evaluate(
        (ws) => {
            window.__auraShot.mock({ 'demo.0.fan': true, 'demo.0.level': 10 });
            window.__auraShot.showWidgets(ws);
        },
        [
            textWidget('tx-blink', 0, 'Farbe', { effect: 'colorBlink', effectColor: 'rgb(0, 200, 0)' }),
            textWidget('tx-alt', 6, 'Waschmaschine', { effect: 'altText', effectText: 'fertig!' }),
            textWidget(
                'tx-marquee',
                12,
                'Ein sehr langer Titel, der niemals in dieses schmale Widget passt',
                { effect: 'marquee', effectSpeed: 'fast' },
                3,
            ),
            textWidget('tx-beat', 15, 'Herz', { effect: 'heartbeat' }, 3),
            textWidget('tx-mark', 18, 'Markiert', { effect: 'highlight' }, 3),
            textWidget('tx-flash', 21, 'Blitz', { effect: 'flash' }, 3),
        ],
    );
    await page.waitForTimeout(1500);
    const title = (id, pseudo = null) =>
        page
            .locator(`.aura-widget-${id} .aura-widget-title`)
            .first()
            .evaluate((el, p) => {
                const cs = getComputedStyle(el, p);
                return {
                    name: cs.animationName,
                    dur: cs.animationDuration,
                    color: cs.getPropertyValue('--aura-fx-color').trim(),
                    content: cs.content,
                    bg: cs.backgroundImage,
                    shift: el.style.getPropertyValue('--aura-fx-shift'),
                    indent: cs.textIndent,
                };
            }, pseudo);
    let st = await title('tx-blink');
    check('colorBlink: animation', st.name === 'auraCondColorBlink', JSON.stringify(st));
    check('colorBlink: second colour reaches the title', st.color === 'rgb(0, 200, 0)', st.color);
    st = await title('tx-alt');
    check('altText: title animation', st.name === 'auraCondAltText', st.name);
    const after = await title('tx-alt', '::after');
    check('altText: ::after shows the text', after.content === '"fertig!"', after.content);
    check(
        'altText: ::after runs in step',
        after.name === 'auraCondAltTextB' && after.dur === '4s',
        JSON.stringify(after),
    );
    st = await title('tx-marquee');
    check('marquee: animation', st.name === 'auraCondMarquee' && st.dur === '2.5s', JSON.stringify(st));
    check('marquee: overflow measured', /^-\d+px$/.test(st.shift) && st.shift !== '-0px', st.shift);
    st = await title('tx-beat');
    check('heartbeat: animation', st.name === 'auraCondHeartbeat', st.name);
    st = await title('tx-mark');
    check('highlight: marker gradient', st.bg.includes('linear-gradient'), st.bg);
    st = await title('tx-flash');
    check('flash: nothing on the first value', st.name === 'none', st.name);
    await page.evaluate(() => window.__auraShot.mock({ 'demo.0.level': 20 }));
    await page.waitForTimeout(300);
    st = await title('tx-flash');
    check('flash: plays on a change', st.name === 'auraCondFlashA', st.name);
    await page.evaluate(() => window.__auraShot.mock({ 'demo.0.level': 30 }));
    await page.waitForTimeout(300);
    st = await title('tx-flash');
    check('flash: next change replays', st.name === 'auraCondFlashB', st.name);
    await page.screenshot({ path: 'tools/tests/out/cond-effects-text.png' });

    // Inline (list row) path: the attribute selectors draw the alternating text too.
    const inline = await page.evaluate(() => {
        const span = document.createElement('span');
        span.textContent = '21 °C';
        span.style.cssText = 'animation: auraCondAltText 4s step-end infinite; --aura-fx-text: "55 %"';
        document.body.appendChild(span);
        const a = getComputedStyle(span, '::after');
        const out = { content: a.content, pos: getComputedStyle(span).position };
        span.remove();
        return out;
    });
    check(
        'altText inline: ::after + position',
        inline.content === '"55 %"' && inline.pos === 'relative',
        JSON.stringify(inline),
    );
    await page.context().close();
}
{
    const page = await open('reduce');
    await page.evaluate(() => {
        window.__auraShot.showWidgets([
            {
                id: 'tx-beat-rm',
                type: 'switch',
                title: 'Herz',
                datapoint: 'demo.0.fan',
                gridPos: { x: 0, y: 0, w: 6, h: 3 },
                options: {
                    conditions: [
                        {
                            id: 'c',
                            logic: 'AND',
                            clauses: [{ datapoint: 'demo.0.fan', operator: 'active', value: '' }],
                            style: {},
                            elements: { title: { effect: 'heartbeat' } },
                        },
                    ],
                },
            },
        ]);
    });
    await page.waitForTimeout(600);
    const name = await page
        .locator('.aura-widget-tx-beat-rm .aura-widget-title')
        .first()
        .evaluate((el) => getComputedStyle(el).animationName);
    check('reduced motion: heartbeat stops', name === 'none', name);
    await page.context().close();
}

// ── editor: effect + speed are stored, rotations greyed where no icon turns ──
{
    const page = await open('no-preference');
    await page.evaluate(() => window.__auraShot.unfoldSections());
    await page.evaluate(() => {
        window.__auraShot.mockServerState({ 'demo.0.fan': true });
        window.__auraShot.showWidgets(
            [
                {
                    id: 'fx-edit',
                    type: 'switch',
                    title: 'Lüfter',
                    datapoint: 'demo.0.fan',
                    gridPos: { x: 0, y: 0, w: 8, h: 4 },
                    options: {
                        conditions: [
                            {
                                id: 'ce',
                                logic: 'AND',
                                clauses: [{ datapoint: 'demo.0.fan', operator: 'active', value: '' }],
                                style: {},
                            },
                        ],
                    },
                },
            ],
            { editMode: true },
        );
        window.__auraShot.setEditMode(true);
    });
    await page.waitForTimeout(500);
    await page.locator('.aura-edit-chrome button').first().click();
    await page.locator('button:has-text("Bedingungen")').first().click();
    const dlg = page.locator('.aura-widget-edit-modal');
    await dlg.waitFor({ timeout: 10000 });
    const card = dlg.locator('.aura-effect-select').first();
    await card.waitFor({ timeout: 10000 });
    const cardOpts = await card.locator('option').evaluateAll((os) => os.map((o) => o.value));
    check(
        'editor: card offers glow and shake, no rotation',
        cardOpts.includes('glow') && cardOpts.includes('shake') && !cardOpts.includes('spin'),
        cardOpts.join(','),
    );
    const speed = dlg.locator('.aura-effect-speed').first();
    check('editor: speed greyed without effect', await speed.isDisabled());
    await card.selectOption('shake');
    await speed.selectOption('fast');
    await page.waitForTimeout(300);
    const stored = await page.evaluate(() => window.__auraShot.widgetOptions('fx-edit').conditions[0]);
    check(
        'editor: effect + speed stored',
        stored.effect === 'shake' && stored.effectSpeed === 'fast',
        JSON.stringify(stored),
    );
    await card.selectOption('glow');
    await page.waitForTimeout(300);
    const glow = await page.evaluate(() => window.__auraShot.widgetOptions('fx-edit').conditions[0]);
    check(
        'editor: glow drops the speed',
        glow.effect === 'glow' && glow.effectSpeed === undefined,
        JSON.stringify(glow),
    );

    // Title element: a rotation stays visible but cannot be picked.
    await dlg.locator('button:has-text("Titel")').first().click();
    const titleFx = dlg.locator('.aura-effect-select').nth(1);
    await titleFx.waitFor({ timeout: 5000 });
    const spinDisabled = await titleFx.locator('option[value="spin"]').evaluate((o) => o.disabled);
    check('editor: title has spin greyed out', spinDisabled);
    const cardSpeeds = await dlg
        .locator('.aura-effect-speed')
        .first()
        .locator('option')
        .evaluateAll((os) => os.map((o) => o.value));
    check('editor: card speed has no datapoint option', !cardSpeeds.includes('dp'), cardSpeeds.join(','));
    await titleFx.selectOption('pulse');
    const titleSpeed = dlg.locator('.aura-effect-speed').nth(1);
    await titleSpeed.selectOption('dp');
    await dlg.locator('.aura-effect-speed-dp').first().fill('demo.0.level');
    await dlg.locator('.aura-effect-speed-max').first().fill('255');
    await page.waitForTimeout(300);
    const el = await page.evaluate(() => window.__auraShot.widgetOptions('fx-edit').conditions[0].elements?.title);
    check(
        'editor: datapoint speed stored',
        el?.effectSpeed === 'dp' && el?.effectSpeedDp === 'demo.0.level' && el?.effectSpeedMax === 255,
        JSON.stringify(el),
    );
    await dlg.locator('.aura-effect-speed-dp').first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: 'tools/tests/out/cond-effects-editor.png' });
    await titleSpeed.selectOption('fast');
    await page.waitForTimeout(300);
    const el2 = await page.evaluate(() => window.__auraShot.widgetOptions('fx-edit').conditions[0].elements?.title);
    check(
        'editor: leaving dp drops its fields',
        el2?.effectSpeed === 'fast' && !el2.effectSpeedDp && !el2.effectSpeedMax,
        JSON.stringify(el2),
    );
    check(
        'editor: title offers the alternating text',
        !(await titleFx.locator('option[value="altText"]').evaluate((o) => o.disabled)),
    );
    await titleFx.selectOption('altText');
    await dlg.locator('.aura-effect-text').first().fill('fertig!');
    await page.waitForTimeout(300);
    const el3 = await page.evaluate(() => window.__auraShot.widgetOptions('fx-edit').conditions[0].elements?.title);
    check(
        'editor: alternating text stored',
        el3?.effect === 'altText' && el3?.effectText === 'fertig!',
        JSON.stringify(el3),
    );
    await titleFx.selectOption('colorBlink');
    await page.waitForTimeout(300);
    const el4 = await page.evaluate(() => window.__auraShot.widgetOptions('fx-edit').conditions[0].elements?.title);
    check(
        'editor: switching effect drops the text',
        el4?.effect === 'colorBlink' && !el4.effectText,
        JSON.stringify(el4),
    );
    check('editor: colour swatch for the colour change', (await dlg.locator('.aura-effect-color').count()) > 0);
    await dlg.locator('.aura-effect-color').first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: 'tools/tests/out/cond-effects-editor-text.png' });
    await dlg.locator('button:has-text("Icon")').first().click();
    const iconFx = dlg.locator('.aura-effect-select').nth(2);
    await iconFx.waitFor({ timeout: 5000 });
    check(
        'editor: icon has the alternating text greyed out',
        await iconFx.locator('option[value="altText"]').evaluate((o) => o.disabled),
    );
    await page.context().close();
}

check('no page error', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
