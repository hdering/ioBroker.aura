// The edit dialog of every widget type, with the frontend on English: no German text in
// the panels (labels, hints, options, section titles), and no page error. Sections are
// unfolded, so every field of the default options is on screen.
//
//   npm run dev            (or set AURA_BASE)
//   node tools/tests/editor-english-ui.mjs
//   AURA_TEST_LANG=de …    shows the check catches German at all (it must fail then)
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5174';
const LANG = process.env.AURA_TEST_LANG ?? 'en';

const mapSrc = fs.readFileSync(new URL('../../src-vis/components/widgets/widgetMap.ts', import.meta.url), 'utf8');
const ALL_TYPES = [...mapSrc.matchAll(/^\s{8}([a-zA-Z]+): [A-Z]\w+Widget,$/gm)].map((m) => m[1]);
// edited through their own editors (group children, header menu), not the widget edit dialog
const OWN_EDITOR = new Set(['group', 'menu', 'devicecard']);
const TYPES = ALL_TYPES.filter((t) => !OWN_EDITOR.has(t));

// German that only German UI text contains
const GERMAN =
    /[äöüÄÖÜß]|\b(keine?|nicht|konfiguriert|wählen|Datenpunkt|Lade|Warte|verbunden|Eintr(ag|äge)|Gerät|Farbe|Größe|Anzeige|Beschriftung|anzeigen|Zeile|Spalte|ausblenden|Breite|Höhe|Schrift|Wert|Werte|Einheit|Aktion|Hinweis|Ziel|Quelle)\b/i;
// what may stay: example datapoint ids and user data in fields
const ALLOWED = [/0_userdata|javascript\.0|hm-rpc|zigbee\.|alias\.0|knx\.0|mqtt\.0/, /HmIP/];

const results = [];
const dump = new Set();
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 60000 });
await page.evaluate((language) => window.__auraShot.setFrontend({ language }), LANG);

check('widget types found', TYPES.length > 40, `${TYPES.length}`);
for (const type of TYPES) {
    errors.length = 0;
    const id = `ed-${type}`;
    await page.evaluate(
        ({ id, type }) => {
            const a = window.__auraShot;
            a.showWidgets([{ id, type, title: 'X', datapoint: '', gridPos: { x: 0, y: 0, w: 8, h: 8 }, options: {} }], {
                editMode: true,
            });
            a.setEditMode(true);
            a.unfoldSections();
        },
        { id, type },
    );
    await page.waitForTimeout(300);
    let lines = [];
    try {
        await page.locator('.aura-edit-chrome button').first().click({ timeout: 5000 });
        await page
            .locator(`button:text-is("${LANG === 'de' ? 'Bearbeiten' : 'Edit'}")`)
            .first()
            .click({ timeout: 5000 });
        const modal = page.locator('.aura-widget-edit-modal').first();
        await modal.waitFor({ timeout: 5000 });
        await page.waitForTimeout(300);
        const text = await modal.innerText();
        lines = text
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => l && GERMAN.test(l) && !ALLOWED.some((a) => a.test(l)));
        await page.keyboard.press('Escape');
        await page.waitForTimeout(150);
    } catch (e) {
        check(`${type}: edit dialog opens`, false, String(e.message).split('\n')[0]);
        continue;
    }
    if (process.env.AURA_TEST_DUMP) for (const l of lines) dump.add(l);
    check(`${type}: editor in English`, lines.length === 0, lines.slice(0, 4).join(' | '));
    check(`${type}: no page error`, errors.length === 0, errors.slice(0, 2).join(' | '));
}

await browser.close();
if (process.env.AURA_TEST_DUMP) fs.writeFileSync(process.env.AURA_TEST_DUMP, [...dump].sort().join('\n'));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
