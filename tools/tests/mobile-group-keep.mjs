// A group with "keep grid on phone" (mobileLayout 'keep') must show its children in full (#1106).
// The phone draws the desktop arrangement scaled to the column width. It used square cells
// (row height = column width) while the gaps stayed at full size: with 31 design columns on a
// 390 px phone the gaps ate the width, the row height fell to its 8 px floor, the children got
// a fraction of their desktop height and the group scrolled inside. The fixture is the
// reporter's export: four trash-schedule tiles (icon, name, days, date) side by side.
//
//   AURA_IOBROKER_URL=http://127.0.0.1:9 npx vite --host 127.0.0.1 --port 5197
//   AURA_BASE=http://127.0.0.1:5197 node tools/tests/mobile-group-keep.mjs
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5173';
const group = JSON.parse(readFileSync(new URL('./fixtures/group-keep-1106.json', import.meta.url), 'utf8'));
const { groupDefs, ...groupWidget } = group;
const childIds = groupDefs[groupWidget.options.defId].map((c) => c.id);

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};

const browser = await chromium.launch();

for (const width of [360, 390, 430]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await ctx.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await page.goto(`${BASE}/?shot=1#/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });

    await page.evaluate(
        ({ defs, widget }) => {
            const vals = {};
            for (const t of ['restmüll', 'papier', 'alttextilien', 'gelberSack']) {
                vals[`trashschedule.0.type.${t}.daysLeft`] = 3;
                vals[`trashschedule.0.type.${t}.nextDateFormat`] = 'Fr. 18.12.2026';
            }
            window.__auraShot.mock(vals);
            window.__auraShot.mockServerState(vals);
            window.__auraShot.groupDefs(defs);
            window.__auraShot.showWidgets([widget]);
        },
        { defs: groupDefs, widget: groupWidget },
    );
    await page.waitForTimeout(800);

    const geo = await page.evaluate(
        ({ gid, ids }) => {
            const g = document.querySelector(`[data-aura-widget="${gid}"]`);
            if (!g) return null;
            const gb = g.getBoundingClientRect();
            // Every scroll box inside the group, the group's own inner area included.
            const overflow = Math.max(
                0,
                ...[...g.querySelectorAll('*')]
                    .filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY))
                    .map((e) => e.scrollHeight - e.clientHeight),
            );
            const kids = ids.map((id) => {
                const el = g.querySelector(`.aura-widget-${id}`);
                const b = el?.getBoundingClientRect();
                // Lowest drawn text or icon of the tile — must sit inside the tile.
                const leaves = el ? [...el.querySelectorAll('span, svg, div')].filter((n) => !n.children.length) : [];
                const contentBottom = Math.max(0, ...leaves.map((n) => n.getBoundingClientRect().bottom));
                return b ? { top: b.top, left: b.left, right: b.right, bottom: b.bottom, contentBottom } : null;
            });
            return { gb: { left: gb.left, right: gb.right, bottom: gb.bottom }, overflow, kids };
        },
        { gid: groupWidget.id, ids: childIds },
    );

    const tag = `${width}px:`;
    check(`${tag} group and its four children rendered`, !!geo && geo.kids.every(Boolean));
    if (geo && geo.kids.every(Boolean)) {
        check(`${tag} group does not scroll inside`, geo.overflow <= 1, `overflow ${geo.overflow}px`);
        const tops = geo.kids.map((k) => Math.round(k.top));
        check(`${tag} children stay side by side`, new Set(tops).size === 1, `tops ${tops.join(',')}`);
        const inside = geo.kids.every(
            (k) => k.left >= geo.gb.left - 1 && k.right <= geo.gb.right + 1 && k.bottom <= geo.gb.bottom + 1,
        );
        check(`${tag} children lie inside the group`, inside);
        const cut = geo.kids.map((k) => Math.round(k.contentBottom - k.bottom)).filter((d) => d > 1);
        check(
            `${tag} tile content is not cut off`,
            cut.length === 0,
            cut.length ? `sticks out ${cut.join(',')}px` : '',
        );
    }
    check(`${tag} no page errors`, pageErrors.length === 0, pageErrors.join(' | '));
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${width}.png` });
    await ctx.close();
}

await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} ok`);
process.exit(failed ? 1 : 0);
