// Value tile "Verbrauch aus Zählerstand" (periodValue, #1089) in the real widget.
//
//   AURA_BASE=http://localhost:5199 node tools/tests/value-period-ui.mjs
//
// Needs a dev server (offline is fine). A gas meter logged every 15 minutes rises by 0.01 m³ per
// step. Checked: today, yesterday and this month count the rises in their calendar window;
// "rate" (Jetzt) is the last 15 minutes per hour;
// valueFactor turns m³ into litres; without periodValue the tile shows the reading.
// Tolerance one log step: like the energy balance, the count starts at the reading the
// adapter hands back from BEFORE the window (borderValues), so the step across midnight is
// booked to the new day.
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const DP = 'demo.0.Gas.Zaehlerstand';
const STEP = 15 * 60_000;
const RISE = 0.01;

const FIXED = (() => {
    const d = new Date();
    d.setHours(19, 20, 0, 0);
    // Not on the 1st: "this month" then starts before "yesterday".
    if (d.getDate() < 3) {
        d.setDate(3);
    }
    return d.getTime();
})();
const day0 = new Date(FIXED);
day0.setHours(0, 0, 0, 0);
const TODAY = day0.getTime();
const YESTERDAY = new Date(day0.getFullYear(), day0.getMonth(), day0.getDate() - 1).getTime();
const MONTH = new Date(day0.getFullYear(), day0.getMonth(), 1).getTime();
const START = MONTH - 5 * 86_400_000;

const pts = [];
let v = 1000;
for (let ts = START; ts <= FIXED; ts += STEP) {
    pts.push([ts, Math.round(v * 1000) / 1000]);
    v += RISE;
}
const readingAt = (t) => {
    let last = pts[0][1];
    for (const [ts, val] of pts) {
        if (ts > t) {
            break;
        }
        last = val;
    }
    return last;
};
const expect = {
    today: readingAt(FIXED) - readingAt(TODAY),
    yesterday: readingAt(TODAY) - readingAt(YESTERDAY),
    month: readingAt(FIXED) - readingAt(MONTH),
};

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};
/**
 * "0,77 m³" / "770 l" → number; the browser's locale decides the separator.
 *
 * @param s
 */
const num = (s) => {
    const m = /-?[\d.,]+/.exec(String(s ?? ''));
    if (!m) {
        return NaN;
    }
    const t = m[0];
    return Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
};

const tile = (id, title, options) => ({
    id,
    type: 'value',
    title,
    datapoint: DP,
    layout: 'default',
    gridPos: { x: 0, y: 0, w: 15, h: 5 },
    options: { unit: ' m³', decimals: 2, showUnit: true, ...options },
});

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
await ctx.clock.setFixedTime(FIXED);
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('  [pageerror]', e.message));
try {
    await page.goto(`${BASE}/?shot=1#/`, { waitUntil: 'networkidle', timeout: 120000 });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 120000 });
    await page.evaluate(
        ({ dp, h, val }) => {
            window.__auraShot.mockHistory({ [dp]: h }, { borderValues: true });
            window.__auraShot.mockObject({
                [dp]: {
                    _id: dp,
                    type: 'state',
                    common: { type: 'number', unit: 'm³', custom: { 'history.0': { enabled: true } } },
                },
            });
            const v = { [dp]: { val, unit: 'm³' } };
            window.__auraShot.mock(v);
            window.__auraShot.mockServerState(v);
        },
        { dp: DP, h: pts, val: pts[pts.length - 1][1] },
    );

    const shown = async (cfg) => {
        await page.evaluate((w) => window.__auraShot.showWidgets([w]), cfg);
        await page.waitForTimeout(1500);
        const text = await page.locator(`[data-aura-widget="${cfg.id}"]`).innerText();
        return { text, value: num(text.replace(cfg.title, '')) };
    };

    const reading = await shown(tile('w-reading', 'Zählerstand', {}));
    check('without periodValue: the reading', Math.abs(reading.value - pts.at(-1)[1]) < 0.01, String(reading.value));

    for (const period of ['today', 'yesterday', 'month']) {
        const r = await shown(tile(`w-${period}`, 'Gas', { periodValue: period }));
        check(
            `${period}: the rises in its calendar window`,
            Math.abs(r.value - expect[period]) <= RISE + 0.001,
            `${r.value} vs ${expect[period].toFixed(2)}`,
        );
    }

    const litres = await shown(
        tile('w-litres', 'Wasser', { periodValue: 'today', valueFactor: 1000, unit: ' l', decimals: 0 }),
    );
    check(
        'valueFactor applies to the counted amount (m³ → l)',
        Math.abs(litres.value - expect.today * 1000) <= RISE * 1000 + 1,
        `${litres.value} vs ${(expect.today * 1000).toFixed(0)}`,
    );

    // "Jetzt" from the counter: one rise of RISE per 15 minutes is RISE * 4 per hour.
    const rate = await shown(tile('w-rate', 'Gas jetzt', { periodValue: 'rate', unit: ' m³/h', decimals: 3 }));
    check(
        'rate: the last 15 minutes, per hour',
        Math.abs(rate.value - RISE * 4) < 0.001,
        `${rate.value} vs ${RISE * 4}`,
    );

    // A counter without a history adapter: no number, a note instead.
    await page.evaluate(() => {
        const dp = 'demo.0.Wasser.OhneHistory';
        window.__auraShot.mockObject({ [dp]: { _id: dp, type: 'state', common: { type: 'number', unit: 'm³' } } });
        const v = { [dp]: { val: 123.4, unit: 'm³' } };
        window.__auraShot.mock(v);
        window.__auraShot.mockServerState(v);
    });
    const bare = {
        ...tile('w-bare', 'Ohne History', { periodValue: 'today' }),
        datapoint: 'demo.0.Wasser.OhneHistory',
    };
    const nb = await shown(bare);
    check('no history: no number', !/123/.test(nb.text), nb.text.replace(/\s+/g, ' '));
    check(
        'no history: the note is shown',
        (await page.locator('[data-aura-widget="w-bare"] [data-aura-no-history]').count()) === 1,
    );
    await shown(tile('w-today-again', 'Gas', { periodValue: 'today' }));
    check(
        'with history: no note',
        (await page.locator('[data-aura-widget="w-today-again"] [data-aura-no-history]').count()) === 0,
    );
} finally {
    await browser.close();
}

const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} failed` : '\nall ok');
process.exit(failed ? 1 : 0);
