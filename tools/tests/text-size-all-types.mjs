// Every widget type's edit dialog: exactly one "Optik" section at most, and no second
// knob for the whole widget's text size (#1128, #1130).
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/text-size-all-types.mjs [--survey] [--only=calendar,mirror]
//
// 1.27.1 gave every type the frame's text size (options.textSize, px). Types that already
// had their own size for all of their text (calendar, JSON table, …) then showed two fields
// doing the same. Those types keep their own field; the frame field is neither offered nor
// applied there (utils/textSize.ts textSizeApplies); the mirror
// takes its target's size and offers no field either. With --survey the script prints every
// label of the dialog that names a text size, per type, to review new types by eye.
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5173';
const SURVEY = process.argv.includes('--survey');
const ONLY = process.argv
    .find((a) => a.startsWith('--only='))
    ?.slice(7)
    .split(',');

const TYPES = readFileSync(new URL('../../src-vis/types/index.ts', import.meta.url), 'utf8')
    .split('export type WidgetType =')[1]
    .split(';')[0]
    .split('|')
    .map((s) => s.trim().replace(/^'|'$/g, ''))
    .filter(Boolean);
if (TYPES.length < 40) {
    console.error(`could not read the WidgetType union (got ${TYPES.length} entries)`);
    process.exit(1);
}

// Types whose own setting already sizes all of their text — the frame field must be absent.
// layout: the layout that draws the own field (feed has it only as a ticker).
const OWN = {
    calendar: {},
    jsontable: {},
    historytable: {},
    adapterlogs: {},
    adapterstatus: {},
    weather: {},
    feed: { layout: 'ticker' },
    // Draws another widget and takes its size when it is picked — no field of its own.
    mirror: {},
};

let failed = 0;
const check = (ok, name, detail = '') => {
    if (!ok) failed++;
    if (!ok || !SURVEY) console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
const settle = (ms = 500) => page.waitForTimeout(ms);

await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded', timeout: 90000 });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 60000 });
await page.evaluate(() => window.__auraShot.unfoldSections());
await page.evaluate(() => window.__auraShot.mock({ 'demo.0.value': { val: 21.5, unit: '°C' } }));
await page.evaluate(() => window.__auraShot.setEditMode(true));

const dlg = page.locator('.aura-widget-edit-modal');
const SIZE_RE = /schriftgr|textgr|skalierung|font ?size|text size/i;

for (const type of TYPES.filter((x) => !ONLY || ONLY.includes(x))) {
    const layout = OWN[type]?.layout;
    const w = {
        id: 'w-t',
        type,
        title: 'T',
        datapoint: 'demo.0.value',
        gridPos: { x: 0, y: 0, w: 12, h: 8 },
        ...(layout ? { layout } : {}),
        options: {},
    };
    await page.evaluate((x) => window.__auraShot.showWidgets([x]), w);
    await settle(700);
    await page.evaluate(() => window.__auraShot.setEditMode(true));
    await settle(300);
    const card = page.locator('[data-aura-widget="w-t"]').first();
    try {
        await card.hover({ timeout: 3000 });
        // Groups and device cards put "fit height to content" in front of the options button.
        const chrome = card.locator('.aura-edit-chrome button');
        if ((await chrome.count()) === 0) {
            // The menu widget has no edit chrome on the dashboard — nothing to check here.
            console.log(`  --   ${type}: no edit chrome on the dashboard`);
            continue;
        }
        const opts = card.locator('.aura-edit-chrome button[title="Widget-Optionen"]');
        await ((await opts.count()) ? opts.first() : chrome.first()).click({ timeout: 3000 });
        await page.locator('button:text-is("Bearbeiten")').click({ timeout: 3000 });
    } catch (e) {
        failed++;
        console.log(`  FAIL ${type}: no edit dialog - ${String(e.message).split('\n')[0]}`);
        await page.keyboard.press('Escape');
        continue;
    }
    await settle(600);
    const info = await dlg.evaluate((root, reSrc) => {
        const re = new RegExp(reSrc, 'i');
        root.querySelectorAll('details').forEach((d) => d.setAttribute('open', ''));
        const optik = [...root.querySelectorAll('[data-aura-config-section] > summary')].filter((e) =>
            e.textContent.trim().toLowerCase().startsWith('optik'),
        ).length;
        const labels = [...root.querySelectorAll('label, span, p, div')]
            .filter((n) => n.children.length === 0 || n.tagName === 'LABEL')
            .map((n) => n.textContent.trim())
            .filter((s) => s && s.length < 70 && re.test(s));
        return {
            optik,
            textSize: root.querySelectorAll('[data-text-scale-input]').length,
            labels: [...new Set(labels)],
        };
    }, SIZE_RE.source);
    if (SURVEY)
        console.log(`${type.padEnd(18)} optik=${info.optik} frame=${info.textSize}  ${info.labels.join(' | ')}`);
    check(info.optik <= 1, `${type}: at most one Optik section`, String(info.optik));
    if (type === 'payback') {
        check(info.textSize === 0, `${type}: per-element sizes, no frame field`, String(info.textSize));
    } else if (OWN[type]) {
        check(info.textSize === 0, `${type}: own text size, no frame field`, String(info.textSize));
    } else {
        check(info.textSize === 1, `${type}: frame text size field once`, String(info.textSize));
    }
    await page.keyboard.press('Escape');
    await settle(300);
}

// The frame size must not scale a type that sizes its text itself.
await page.evaluate(() =>
    window.__auraShot.showWidgets([
        {
            id: 'w-cal',
            type: 'calendar',
            title: 'Kal',
            datapoint: '',
            gridPos: { x: 0, y: 0, w: 6, h: 6 },
            options: { textSize: 20 },
        },
        {
            id: 'w-val',
            type: 'value',
            title: 'Wert',
            datapoint: 'demo.0.value',
            gridPos: { x: 6, y: 0, w: 6, h: 6 },
            options: { textSize: 20 },
        },
    ]),
);
await settle(1000);
const fsOf = (id) =>
    page
        .locator(`[data-aura-widget="${id}"]`)
        .first()
        .evaluate((el) => {
            const box = el.closest('.aura-widget') ?? el.querySelector('.aura-widget') ?? el;
            return getComputedStyle(box).getPropertyValue('--font-scale').trim();
        });
const calFs = await fsOf('w-cal');
const valFs = await fsOf('w-val');
check(calFs === '1' || calFs === '', 'calendar ignores a stored textSize', calFs);
check(Math.abs(parseFloat(valFs) - 20 / 14) < 1e-6, 'value widget still applies textSize', valFs);

check(pageErrors.length === 0, 'no page errors', pageErrors.slice(0, 3).join(' | '));
await browser.close();
console.log(failed ? `\n${failed} FAILED` : '\nall ok');
process.exit(failed ? 1 : 0);
