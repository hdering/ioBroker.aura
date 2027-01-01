// Der Vollbild-Knopf am Widget-Rahmen (Issue #644).
//
//   npm run dev            (oder AURA_BASE setzen)
//   node tools/tests/widget-fullscreen.mjs
//
// Geprüft wird, was nur im Browser sichtbar wird: dass der Knopf ohne die Option
// gar nicht existiert, dass er auf Touch-Geräten dauerhaft sichtbar ist und mit
// Maus erst beim Überfahren (sonst läge er dauerhaft auf dem Wert, den viele
// Widgets in dieselbe Ecke zeichnen), dass das Overlay den Bildschirm füllt und
// sich wieder schließt, und dass er sich die rechte obere Ecke mit dem
// Aktions-Knopf aus #527 teilt, statt auf ihm zu liegen.
//
// Die reine Platzierungsrechnung steht in tools/tests/widget-fullscreen-logic.mjs.
import { chromium, firefox } from 'playwright';

const BASE = process.env.AURA_BASE ?? 'http://localhost:5173';
const DESKTOP = { width: 1400, height: 900 };

const results = [];
const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
};

const widget = (id, type, options = {}) => ({
    id,
    type,
    title: 'Vollbild-Probe',
    datapoint: '',
    layout: 'default',
    gridPos: { x: 0, y: 0, w: 20, h: 10 },
    options,
});

const browser = await chromium.launch();
const pageErrors = [];

/** Öffnet das Dashboard mit den übergebenen Widgets und liefert die Seite. */
async function open(ctxOptions) {
    const ctx = await browser.newContext({ viewport: DESKTOP, ignoreHTTPSErrors: true, ...ctxOptions });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
    return { ctx, page };
}

async function show(page, widgets, opts = {}) {
    await page.evaluate(([w, o]) => window.__auraShot.showWidgets(w, o), [widgets, opts]);
    await page.waitForTimeout(450);
}

const btn = '[data-fullscreen-open]';
const overlay = '[data-widget-fullscreen]';

// ── 1. Maus-Kontext: ohne Option kein Knopf, mit Option erst beim Überfahren ──────────
{
    const { ctx, page } = await open({});

    await show(page, [widget('fs-plain', 'value')]);
    check('ohne Option kein Knopf', (await page.locator(btn).count()) === 0);

    await show(page, [widget('fs-on', 'value', { fullscreenWidget: true })]);
    check('mit Option ist der Knopf im DOM', (await page.locator(btn).count()) === 1);

    const opacity = () => page.locator(btn).evaluate((el) => Number(getComputedStyle(el).opacity));
    check('mit Maus zunächst unsichtbar', (await opacity()) === 0, `opacity ${await opacity()}`);

    await page.hover('[data-aura-widget="fs-on"]');
    await page.waitForTimeout(250);
    const hovered = await opacity();
    check('erscheint beim Überfahren des Widgets', hovered > 0, `opacity ${hovered}`);

    // ── 2. Öffnen, Größe, Schließen ──────────────────────────────────────────────────
    await page.click(btn);
    await page.waitForTimeout(400);
    check('Klick öffnet das Overlay', (await page.locator(overlay).count()) === 1);

    const box = await page.locator(`${overlay} .aura-widget`).first().boundingBox();
    check(
        'das Widget füllt den Bildschirm',
        box && box.height > DESKTOP.height * 0.8 && box.width > DESKTOP.width * 0.8,
        box ? `${Math.round(box.width)}x${Math.round(box.height)}` : 'keine Box',
    );
    check('im Overlay gibt es keinen zweiten Vollbild-Knopf', (await page.locator(`${overlay} ${btn}`).count()) === 0);
    // Das Kreuz lag über der rechten oberen Ecke der Karte und verdeckte Kopfwerte und die
    // Blätter-Leiste der Diagramme (#871) — jetzt beginnt die Karte darunter.
    const closeBox = await page.locator('[data-widget-fullscreen-close]').boundingBox();
    check(
        'das Kreuz verdeckt die Karte nicht',
        closeBox && box && closeBox.y + closeBox.height <= box.y,
        closeBox && box ? `Kreuz bis ${Math.round(closeBox.y + closeBox.height)}, Karte ab ${Math.round(box.y)}` : '',
    );

    await page.click('[data-widget-fullscreen-close]');
    await page.waitForTimeout(300);
    check('das Kreuz schließt', (await page.locator(overlay).count()) === 0);

    await page.hover('[data-aura-widget="fs-on"]');
    await page.click(btn);
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check('Esc schließt', (await page.locator(overlay).count()) === 0);

    // ── 3. Ecke ──────────────────────────────────────────────────────────────────────
    await show(page, [widget('fs-tl', 'value', { fullscreenWidget: true, fullscreenPosition: 'tl' })]);
    await page.hover('[data-aura-widget="fs-tl"]');
    await page.waitForTimeout(200);
    const card = await page.locator('[data-aura-widget="fs-tl"] .aura-widget').first().boundingBox();
    const left = await page.locator(btn).boundingBox();
    check(
        '"links oben" setzt den Knopf an den linken Rand',
        left && card && left.x - card.x < card.width / 2,
        left && card ? `Knopf x=${Math.round(left.x)}, Karte x=${Math.round(card.x)}` : 'keine Box',
    );

    // ── 4. Editor und ausgenommene Typen ─────────────────────────────────────────────
    await show(page, [widget('fs-edit', 'value', { fullscreenWidget: true })], { editMode: true });
    check('im Editor kein Knopf', (await page.locator(btn).count()) === 0);

    await show(page, [widget('fs-cam', 'camera', { fullscreenWidget: true })]);
    check('camera bekommt keinen Knopf', (await page.locator(btn).count()) === 0);

    // ── 4b. iFrame nutzt den Rahmen-Knopf (#813) ─────────────────────────────────────
    // Gespeichert mit dem alten Schlüssel, im Modus "action" (Sperrschicht über der Seite).
    await show(page, [
        widget('fs-iframe', 'iframe', {
            fullscreenButton: true,
            interactionMode: 'action',
            iframeUrl: 'about:blank',
        }),
    ]);
    check('iframe: der alte Schlüssel ergibt den Rahmen-Knopf', (await page.locator(btn).count()) === 1);
    check('iframe: in der Kachel liegt die Sperrschicht', (await page.locator('[data-iframe-blocker]').count()) === 1);
    await page.hover('[data-aura-widget="fs-iframe"]');
    await page.waitForTimeout(250);
    await page.click(btn);
    await page.waitForTimeout(400);
    check('iframe: Klick öffnet das Overlay', (await page.locator(overlay).count()) === 1);
    check('iframe: im Overlay steckt die Seite', (await page.locator(`${overlay} iframe`).count()) === 1);
    check(
        'iframe: im Overlay ist die Seite bedienbar (keine Sperrschicht)',
        (await page.locator(`${overlay} [data-iframe-blocker]`).count()) === 0,
    );
    const ifBox = await page.locator(`${overlay} iframe`).boundingBox();
    check(
        'iframe: die Seite füllt das Overlay weitgehend',
        ifBox && ifBox.height > DESKTOP.height * 0.75 && ifBox.width > DESKTOP.width * 0.9,
        ifBox ? `${Math.round(ifBox.width)}x${Math.round(ifBox.height)}` : 'keine Box',
    );
    // Die Kachel darunter darf nicht weiterspielen — sonst läuft der Ton doppelt (#904).
    check('iframe: die Kachel darunter lädt ihre Seite ab', (await page.locator('iframe').count()) === 1);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check('iframe: Esc schließt', (await page.locator(overlay).count()) === 0);
    check('iframe: nach dem Schließen lädt die Kachel neu', (await page.locator('iframe').count()) === 1);

    // ── 4c. Dasselbe als Kind einer Gruppe, die Gruppe im Vollbild (#904) ─────────────
    await page.evaluate(() =>
        window.__auraShot.groupDefs({
            'def-fs-if': [
                {
                    id: 'fs-gif',
                    type: 'iframe',
                    title: 'Stream',
                    datapoint: '',
                    gridPos: { x: 0, y: 0, w: 15, h: 6 },
                    options: { iframeUrl: 'about:blank', keepAlive: true },
                },
            ],
        }),
    );
    await show(page, [{ ...widget('fs-grp', 'group', { defId: 'def-fs-if', fullscreenWidget: true }) }]);
    check('gruppe: Kachel zeigt das iFrame', (await page.locator('iframe').count()) === 1);
    await page.hover('[data-aura-widget="fs-grp"]');
    await page.waitForTimeout(250);
    await page.locator(btn).first().click();
    await page.waitForTimeout(400);
    check('gruppe: Overlay offen', (await page.locator(overlay).count()) === 1);
    check(
        'gruppe: nur das iFrame im Overlay läuft (auch mit keepAlive)',
        (await page.locator('iframe').count()) === 1 && (await page.locator(`${overlay} iframe`).count()) === 1,
        `${await page.locator('iframe').count()} iframes`,
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check('gruppe: nach dem Schließen ist das Kachel-iFrame zurück', (await page.locator('iframe').count()) === 1);

    // ── 5. Geteilte Ecke mit dem Aktions-Knopf aus #527 ──────────────────────────────
    await show(page, [
        widget('fs-html', 'html', {
            fullscreenWidget: true,
            htmlContent: '<div style="height:100%">Inhalt</div>',
            clickAction: { kind: 'link-external', url: 'https://example.invalid', newTab: true },
        }),
    ]);
    await page.hover('[data-aura-widget="fs-html"]');
    await page.waitForTimeout(250);
    const action = await page.locator('[data-embed-action]').boundingBox();
    const full = await page.locator(btn).boundingBox();
    check('beide Knöpfe sind sichtbar', !!action && !!full);
    check(
        'sie liegen nebeneinander statt übereinander',
        action && full && Math.abs(action.x - full.x) >= 28,
        action && full ? `Abstand ${Math.round(Math.abs(action.x - full.x))}px` : 'keine Box',
    );

    // ── 6. Das Optionen-Panel schreibt die beiden Schlüssel, die der Rahmen liest ─────
    await show(page, [widget('fs-cfg', 'value')], { editMode: true });
    await page.click('[data-aura-widget="fs-cfg"] .aura-edit-chrome button:last-child');
    await page.waitForTimeout(250);
    await page
        .getByRole('button', { name: /Bearbeiten/ })
        .first()
        .click();
    await page.waitForTimeout(400);
    await page.getByText('Darstellung', { exact: true }).first().click();
    await page.waitForTimeout(250);
    const fsLabel = page.getByText('Vollbild-Knopf', { exact: true });
    check('das Panel bietet den Schalter an', (await fsLabel.count()) === 1);
    await fsLabel.locator('xpath=following-sibling::button[1]').click();
    await page.waitForTimeout(250);
    const afterToggle = await page.evaluate(() => window.__auraShot.widgetOptions('fs-cfg'));
    check(
        'der Schalter schreibt fullscreenWidget',
        afterToggle?.fullscreenWidget === true,
        JSON.stringify(afterToggle),
    );
    await page.getByRole('button', { name: 'rechts unten' }).click();
    await page.waitForTimeout(250);
    const afterChip = await page.evaluate(() => window.__auraShot.widgetOptions('fs-cfg'));
    check(
        'die Ecken-Chips schreiben fullscreenPosition',
        afterChip?.fullscreenPosition === 'br',
        JSON.stringify(afterChip),
    );

    const scrToggle = page.locator('[data-fullscreen-screen-toggle]');
    check('der Bildschirm-Schalter erscheint mit dem Knopf', (await scrToggle.count()) === 1);
    await scrToggle.click();
    await page.waitForTimeout(250);
    const afterScr = await page.evaluate(() => window.__auraShot.widgetOptions('fs-cfg'));
    check('der Schalter schreibt fullscreenScreen', afterScr?.fullscreenScreen === true, JSON.stringify(afterScr));

    // ── 6a. iFrame: derselbe Schalter unter Darstellung, alter Schlüssel fällt weg (#813) ──
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    await show(page, [widget('fs-ifcfg', 'iframe', { fullscreenButton: true, iframeUrl: 'about:blank' })], {
        editMode: true,
    });
    await page.click('[data-aura-widget="fs-ifcfg"] .aura-edit-chrome button:last-child');
    await page.waitForTimeout(250);
    await page
        .getByRole('button', { name: /Bearbeiten/ })
        .first()
        .click();
    await page.waitForTimeout(400);
    await page.getByText('Darstellung', { exact: true }).first().click();
    await page.waitForTimeout(250);
    check('iframe: kein eigener "Vollbild-Button" mehr', (await page.getByText('Vollbild-Button').count()) === 0);
    const ifLabel = page.getByText('Vollbild-Knopf', { exact: true });
    check('iframe: der Vollbild-Knopf steht unter Darstellung', (await ifLabel.count()) === 1);
    check(
        'iframe: alter Schlüssel zeigt den Schalter als an (Bildschirmfüllend sichtbar)',
        (await page.locator('[data-fullscreen-screen-toggle]').count()) === 1,
    );
    await ifLabel.locator('xpath=following-sibling::button[1]').click();
    await page.waitForTimeout(250);
    const ifAfter = await page.evaluate(() => window.__auraShot.widgetOptions('fs-ifcfg'));
    check(
        'iframe: Ausschalten schreibt fullscreenWidget und räumt fullscreenButton ab',
        ifAfter?.fullscreenWidget === false && ifAfter?.fullscreenButton === undefined,
        JSON.stringify(ifAfter),
    );

    await ctx.close();
}

// ── 6b. Bildschirmfüllend über die Fullscreen-API des Browsers (Issue #711) ──────────
{
    const { ctx, page } = await open({});
    const fsEl = () => page.evaluate(() => !!document.fullscreenElement);
    const openFs = async (id) => {
        await page.hover(`[data-aura-widget="${id}"]`);
        await page.click(btn);
        await page.waitForTimeout(400);
    };

    await show(page, [widget('fs-win', 'value', { fullscreenWidget: true })]);
    await openFs('fs-win');
    check('ohne Option kein Browser-Vollbild', !(await fsEl()));
    await page.click('[data-widget-fullscreen-close]');
    await page.waitForTimeout(300);

    await show(page, [widget('fs-scr', 'value', { fullscreenWidget: true, fullscreenScreen: true })]);
    await openFs('fs-scr');
    check('mit Option geht die Seite ins Browser-Vollbild', await fsEl());
    check('das Overlay ist offen', (await page.locator(overlay).count()) === 1);
    await page.click('[data-widget-fullscreen-close]');
    await page.waitForTimeout(400);
    check('das Kreuz beendet auch das Browser-Vollbild', !(await fsEl()));

    // Esc im echten Vollbild nimmt der Browser selbst — nachgestellt über exitFullscreen.
    await openFs('fs-scr');
    await page.evaluate(() => document.exitFullscreen());
    await page.waitForTimeout(400);
    check('Verlassen des Browser-Vollbilds schließt das Overlay', (await page.locator(overlay).count()) === 0);

    // War die Seite schon im Vollbild (F11/Kiosk), bleibt sie es nach dem Schließen.
    await page.evaluate(() => {
        const b = document.createElement('button');
        b.id = 'pre-fs';
        b.textContent = 'fs';
        b.style.cssText = 'position:fixed;left:0;bottom:0;z-index:99999';
        b.onclick = () => document.documentElement.requestFullscreen();
        document.body.appendChild(b);
    });
    await page.click('#pre-fs');
    await page.waitForTimeout(400);
    await page.evaluate(() => document.getElementById('pre-fs').remove());
    check('Vorbedingung: Seite schon im Vollbild', await fsEl());
    await openFs('fs-scr');
    await page.click('[data-widget-fullscreen-close]');
    await page.waitForTimeout(400);
    check('fremdes Vollbild bleibt nach dem Schließen', await fsEl());
    await page.evaluate(() => document.exitFullscreen());

    await ctx.close();
}

// ── 6b. Breakpoint-Wechsel im Browser-Vollbild (#711) ────────────────────────────────
// Das Vollbild vergrößert das Fenster. Kreuzt das einen Breakpoint, wechselt das
// Dashboard zwischen Raster und Handy-Fluss und hängt das Overlay neu ein — das darf
// das Vollbild nicht beenden. Firefox vergrößert das Fenster beim Vollbild wirklich
// (851 → Bildschirmbreite), auf dem Handy im Querformat kommen Status- und
// Navigationsleiste dazu; Chromium headless nicht, dort per Einstellung nachgestellt.
{
    const scrWidget = widget('fs-bp', 'value', { fullscreenWidget: true, fullscreenScreen: true });
    const state = (page) =>
        page.evaluate(() => ({
            fs: !!document.fullscreenElement,
            ov: !!document.querySelector('[data-widget-fullscreen]'),
        }));
    const openBp = async (page) => {
        await page.hover('[data-aura-widget="fs-bp"]');
        await page.click(btn);
        await page.waitForTimeout(800);
    };

    const ff = await firefox.launch();
    const fctx = await ff.newContext({ viewport: { width: 851, height: 393 } });
    const fpage = await fctx.newPage();
    fpage.on('pageerror', (e) => pageErrors.push(e.message));
    await fpage.goto(`${BASE}/?shot=1`, { waitUntil: 'domcontentloaded' });
    await fpage.waitForFunction(() => !!window.__auraShot?.ready, { timeout: 30000 });
    await fpage.evaluate(() => window.__auraShot.setFrontend({ mobileBreakpoint: 1000 }));
    await show(fpage, [scrWidget]);
    await openBp(fpage);
    const ffState = await state(fpage);
    check(
        'Firefox: Vollbild übersteht den Wechsel Handy-Fluss → Raster',
        ffState.fs && ffState.ov,
        JSON.stringify(ffState),
    );
    await fpage.click('[data-widget-fullscreen-close]');
    await fpage.waitForTimeout(400);
    check('Firefox: das Kreuz beendet danach das Browser-Vollbild', !(await state(fpage)).fs);
    await fctx.close().catch(() => {});
    await ff.close().catch(() => {});

    const { ctx, page } = await open({});
    await show(page, [scrWidget]);
    await openBp(page);
    await page.evaluate(() => window.__auraShot.setFrontend({ mobileBreakpoint: 2000 }));
    await page.waitForTimeout(600);
    const flipped = await state(page);
    check(
        'Chromium: Vollbild übersteht den Wechsel Raster → Handy-Fluss',
        flipped.fs && flipped.ov,
        JSON.stringify(flipped),
    );
    await page.click('[data-widget-fullscreen-close]');
    await page.waitForTimeout(400);
    check('Chromium: das Kreuz beendet danach das Browser-Vollbild', !(await state(page)).fs);
    await ctx.close();
}

// ── 6c. Das Overlay übersteht den Zweigwechsel, ohne neu eingehängt zu werden (#728) ───
// Ein Handy im Querformat kippt beim Ein-/Ausblenden seiner Leisten zwischen Raster
// und Handy-Fluss. Hing das Overlay im jeweiligen Zweig, wurde es bei jedem Kippen
// neu eingehängt — ein Diagramm darin lud jedes Mal neu und zeigte fast nur
// „Keine Daten“. Geprüft wird, dass Overlay und Widget-Karte dieselben Knoten bleiben.
{
    const { ctx, page } = await open({ viewport: { width: 851, height: 393 }, hasTouch: true });
    await page.evaluate(() => window.__auraShot.setFrontend({ mobileBreakpoint: 600 }));
    await show(page, [widget('fs-flip', 'value', { fullscreenWidget: true })]);
    await page.locator(btn).first().click();
    await page.waitForTimeout(400);
    await page.evaluate(() => {
        document.querySelector('[data-widget-fullscreen] .aura-widget').__probe728 = true;
    });
    for (const mb of [1000, 600, 1000, 600]) {
        await page.evaluate((m) => window.__auraShot.setFrontend({ mobileBreakpoint: m }), mb);
        await page.waitForTimeout(150);
    }
    const kept = await page.evaluate(() => ({
        overlays: document.querySelectorAll('[data-widget-fullscreen]').length,
        same: document.querySelector('[data-widget-fullscreen] .aura-widget')?.__probe728 === true,
    }));
    check('Zweigwechsel: genau ein Overlay offen', kept.overlays === 1, JSON.stringify(kept));
    check('Zweigwechsel: das Widget im Overlay wird nicht neu eingehängt', kept.same, JSON.stringify(kept));
    await ctx.close();
}

// ── 6c. Hintergrundbild am Layout (#1114) ────────────────────────────────────────────
// Ein Hintergrundbild gibt dem Inhaltscontainer isolation: isolate. Lag das Overlay
// darin, blieb es mit z-[900] in dessen Stapelkontext gefangen, und die Tab-Leiste
// (z-20, außerhalb) lag oben drauf. Das Overlay hängt deshalb an der Seitenwurzel.
{
    const { ctx, page } = await open({});
    await show(page, [widget('fs-bg', 'value', { fullscreenWidget: true })], {
        backgroundImage: { src: 'linear-gradient(135deg, #335 0%, #533 100%)' },
    });
    // Mit nur einem Tab zeichnet der Shot-Modus keine Tab-Leiste. Ein Ersatz mit
    // ihrem z-index an ihrem Platz — in der Seitenwurzel, außerhalb des isolierten
    // Inhaltscontainers — zeigt, ob das Overlay über ihr liegt.
    const bar = await page.evaluate(() => {
        const el = document.createElement('div');
        el.dataset.probe1114 = '';
        el.style.cssText = 'position:relative;z-index:20;height:40px;background:#f0f';
        const root = document.querySelector('.aura-page');
        root.insertBefore(el, root.firstChild);
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.hover('[data-aura-widget="fs-bg"]');
    await page.waitForTimeout(250);
    await page.click(btn);
    await page.waitForTimeout(400);
    const where = await page.evaluate((bar) => {
        const ov = document.querySelector('[data-widget-fullscreen]');
        const isolated = (() => {
            for (let el = ov?.parentElement; el; el = el.parentElement) {
                if (getComputedStyle(el).isolation === 'isolate') {
                    return true;
                }
            }
            return false;
        })();
        // Oben links, wo Kopfzeile und Tab-Leiste liegen, und mitten auf der Ersatz-Leiste.
        const hits = [{ x: 4, y: 4 }, bar].map((p) => !!ov?.contains(document.elementFromPoint(p.x, p.y)));
        return { open: !!ov, isolated, hits, inPage: !!ov?.parentElement?.matches('.aura-page') };
    }, bar);
    check('Hintergrundbild: Overlay offen', where.open, JSON.stringify(where));
    check('Hintergrundbild: Overlay hängt an der Seitenwurzel', where.inPage && !where.isolated, JSON.stringify(where));
    check('Hintergrundbild: nichts liegt über dem Overlay', where.hits.every(Boolean), JSON.stringify(where));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    check('Hintergrundbild: Esc schließt', (await page.locator(overlay).count()) === 0);
    await ctx.close();
}

// ── 7. Touch-Kontext: dauerhaft sichtbar ─────────────────────────────────────────────
{
    const { ctx, page } = await open({ hasTouch: true, isMobile: true });
    await show(page, [widget('fs-touch', 'value', { fullscreenWidget: true })]);
    const opacity = await page.locator(btn).evaluate((el) => Number(getComputedStyle(el).opacity));
    check('ohne Hover-Fähigkeit dauerhaft sichtbar', opacity > 0, `opacity ${opacity}`);
    await ctx.close();
}

await browser.close();

check('keine JS-Fehler', pageErrors.length === 0, pageErrors.join(' | '));

const failed = results.filter((r) => !r.ok);
console.log(`\nwidget-fullscreen: ${results.length - failed.length}/${results.length} passed\n`);
process.exit(failed.length ? 1 : 0);
