// Verifies that controls follow the dashboard font scale (Typography → font size),
// not only the text: shutter buttons, the widget icon, the switch toggle.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/ui-scale-controls.mjs
//
// At scale 1 every size stays what it was (metrics are measured there); at 1.5 the
// shutter's up/stop/down buttons, their icons and the widget icon grow by 1.5, the
// slide toggle as a whole.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 20000 });

const widgets = [
    {
        id: 'w-ui-scale-shutter',
        type: 'shutter',
        title: 'Rollladen',
        datapoint: '0_userdata.0.uiScale.shutter',
        layout: 'default',
        gridPos: { x: 0, y: 0, w: 4, h: 12 },
        options: { icon: 'Blinds' },
    },
    {
        id: 'w-ui-scale-switch',
        type: 'switch',
        title: 'Schalter',
        datapoint: '0_userdata.0.uiScale.switch',
        layout: 'default',
        gridPos: { x: 4, y: 0, w: 4, h: 2 },
        options: {},
    },
];

async function measure(fontScale, controlScale) {
    // controlScale unset = controls follow the font scale
    await page.evaluate(
        ([f, c]) => window.__auraShot.setFrontend({ fontScale: f, controlScale: c ?? undefined }),
        [fontScale, controlScale ?? null],
    );
    await page.evaluate((ws) => {
        window.__auraShot.mock({ '0_userdata.0.uiScale.shutter': 40, '0_userdata.0.uiScale.switch': true });
        window.__auraShot.showWidgets(ws);
    }, widgets);
    await page.waitForSelector('[data-aura-widget="w-ui-scale-shutter"] .aura-widget-action button', {
        timeout: 15000,
    });
    await page.waitForTimeout(400);
    return page.evaluate(() => {
        const shutter = document.querySelector('[data-aura-widget="w-ui-scale-shutter"]');
        const btn = shutter.querySelector('.aura-widget-action button');
        const btnSvg = btn.querySelector('svg');
        const icon = shutter.querySelector('.aura-widget-icon');
        const title = shutter.querySelector('.aura-widget-title');
        const sw = document.querySelector('[data-aura-widget="w-ui-scale-switch"] button.aura-ui-zoom');
        const r = (el) => el.getBoundingClientRect();
        return {
            btnH: r(btn).height,
            btnSvg: r(btnSvg).width,
            icon: r(icon).width,
            titlePx: parseFloat(getComputedStyle(title).fontSize),
            toggleW: sw ? r(sw).width : null,
            toggleH: sw ? r(sw).height : null,
        };
    });
}

const one = await measure(1);
check('scale 1: shutter button icon 14 px', near(one.btnSvg, 14, 0.5), `${one.btnSvg}`);
check(
    'scale 1: toggle 48×24',
    one.toggleW !== null && near(one.toggleW, 48) && near(one.toggleH, 24),
    `${one.toggleW}×${one.toggleH}`,
);

const big = await measure(1.5);
check('scale 1.5: shutter button icon 21 px', near(big.btnSvg, 21, 0.5), `${big.btnSvg}`);
check('scale 1.5: shutter button grows', big.btnH >= one.btnH * 1.3, `${one.btnH} → ${big.btnH}`);
check('scale 1: widget icon 20 px', near(one.icon, 20, 0.5), `${one.icon}`);
check('scale 1.5: widget icon 30 px', near(big.icon, 30, 0.5), `${big.icon}`);
check(
    'scale 1.5: toggle grows as a whole',
    big.toggleW !== null && near(big.toggleW, 72, 1) && near(big.toggleH, 36, 1),
    `${big.toggleW}×${big.toggleH}`,
);

// ── Separate factors: controls on their own, text on its own ────────────────
const ctlOnly = await measure(1, 1.5);
check('controls 1.5 / font 1: button icon 21 px', near(ctlOnly.btnSvg, 21, 0.5), `${ctlOnly.btnSvg}`);
check('controls 1.5 / font 1: toggle 72×36', near(ctlOnly.toggleW, 72, 1), `${ctlOnly.toggleW}×${ctlOnly.toggleH}`);
check(
    'controls 1.5 / font 1: title text stays',
    near(ctlOnly.titlePx, one.titlePx, 0.1),
    `${one.titlePx} → ${ctlOnly.titlePx}`,
);
const fontOnly = await measure(1.5, 1);
check('font 1.5 / controls 1: button icon stays 14 px', near(fontOnly.btnSvg, 14, 0.5), `${fontOnly.btnSvg}`);
check(
    'font 1.5 / controls 1: toggle stays 48×24',
    near(fontOnly.toggleW, 48, 1),
    `${fontOnly.toggleW}×${fontOnly.toggleH}`,
);
check(
    'font 1.5 / controls 1: title text grows',
    near(fontOnly.titlePx, one.titlePx * 1.5, 0.2),
    `${one.titlePx} → ${fontOnly.titlePx}`,
);

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
