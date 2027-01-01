# Layouts & Theme

Jedes Layout hat eigene Tabs und Widgets — ideal für verschiedene Tablets oder Räume. Darunter die Gruppen der Seite **Frontend-Design**: global, pro Layout oder pro Bereich, so weit die Kette der Gruppe reicht (siehe [Geltungsbereich](#geltungsbereich)).

## Layouts

Links der Baum aus Layouts und ihren Bereichen, rechts das gewählte Element. Die Auswahl steht in der URL (`#/admin/layouts?ctx=<id>`).

![](./assets/layouts.png)

| Element                    |                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------- |
| Baum (links)               | Layouts mit URL und ihre Bereiche mit Tab-Anzahl; Layouts per Griff sortieren          |
| Kopf                       | Icon (klicken = ändern), Name, URL, Anzahl Bereiche/Tabs/Widgets                       |
| Im Frontend öffnen         | Layout im Frontend in neuem Tab                                                        |
| Frontend-Design            | Öffnet den Geltungsbereich des Layouts im Frontend-Design (Abschnitte unten)             |
| ⋯                          | Duplizieren, Exportieren, Löschen (zweiter Klick bestätigt)                            |
| Allgemein                  | Name, URL-Slug (erstes Layout = Startseite `#/`), Icon, [Hintergrundbild](./editor#hintergrundbild) |
| Start & Menü               | Standard-Bereich; Sprung zu Bereichs-Menü, Header und Tab-Leiste im Frontend-Design    |
| Bereiche                   | Reihenfolge = Bereichs-Menü; Standard-Chip, Auge = aus dem Menü ausblenden, ⋯ je Zeile |
| Neues Layout / Importieren | Anlegen bzw. aus JSON einfügen; das neue Layout wird sofort ausgewählt                |

### Bereich

![](./assets/layouts-bereich.png)

| Element            |                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------- |
| Kopf               | Brotkrume Layout / Bereich, URL, Standard- und Ausgeblendet-Chip                        |
| Im Editor öffnen   | Bereich im [Dashboard-Editor](./editor)                                                 |
| ⋯                  | Duplizieren, in anderes Layout verschieben/kopieren, Exportieren, Löschen               |
| Allgemein          | Name, URL-Slug (`/s/…`), Icon, [Hintergrundbild](./editor#hintergrundbild)               |
| Sichtbarkeit       | Layout-Standard, aus Menü ausblenden, Menü in diesem Bereich verbergen, [Tabs im Bereichs-Menü](#tabs-im-bereichs-menu) abweichend vom Layout |
| Tabs               | Reihenfolge = Tab-Leiste; Standard-Tab (Radio), Auge = aus Tab-Leiste ausblenden, Editor |
| Tab suchen         | Filtert die Liste nach Name oder Slug                                                   |
| Neuer Tab          | Legt einen leeren Tab im Bereich an                                                      |

### Verknüpfte Tabs

Ein Tab in mehreren Layouts, gepflegt nur einmal — z. B. ein Layout pro Person mit einer Auswahl der Seiten.

| Wo / Was                 |                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------- |
| Anlegen                  | Editor → Ziel-Layout öffnen → **+ Tab** → **Bestehenden Tab verknüpfen** → Tab wählen             |
| Original wechseln        | ⚙ am verknüpften Tab → Auswahl **Zeigt den Inhalt von**                                           |
| Eigen pro Layout         | Name, Icon, URL-Slug, Reihenfolge, Standard-Tab, Ausblenden, Bedingungen, Marker, Theme des Layouts |
| Vom Original             | Widgets und PIN (Tab- oder Bereichs-PIN des Originals; ein Code entsperrt beide)                  |
| Symbol 🔗 am Tab         | Nur im Editor; im Frontend verhält sich der Tab wie jeder andere                                  |
| Tab öffnen im Editor     | Hinweis statt Widgets, **Original bearbeiten** springt hin                                         |
| ⚙ am Original            | **Verknüpft in** listet alle Verknüpfungen                                                        |
| Original gelöscht        | Verknüpfung bleibt leer, Editor meldet „Original-Tab existiert nicht mehr“                       |

Tab nur auf bestimmten Geräten zeigen: Tab-Bedingung mit `{{clientId}}` im Datenpunkt, z. B. `0_userdata.0.aura.{{clientId}}.zeigeRechner` = `false` → verbergen. `{{clientId}}` steht für das Gerät, auf dem das Dashboard läuft; dafür jedem Gerät eine feste [Client-ID](./settings#client-id) geben. Gilt auch für Bereichs-Bedingungen. Ausblenden ist kein Schutz — der Tab bleibt über seine Adresse erreichbar.

## Geltungsbereich

Links der Baum **Global → Layout → Bereich**, rechts drei Zeilen mit den Gruppen. Der Name einer Zeile ist die Kette, entlang der ihre Gruppen abweichen dürfen; die Leiste darüber sagt, was gerade bearbeitet wird.

![](./assets/design-layout.png)

| Zeile                     | Gruppen                                                                    | Abweichen dürfen      |
| ------------------------- | -------------------------------------------------------------------------- | --------------------- |
| Global                    | Werte & Formatierung, Meine Themes, Verhalten                              | niemand               |
| Global → Layout           | Header, Bereichs-Menü, Icons                                               | Layouts               |
| Global → Layout → Bereich | Tab-Leiste, Theme & CSS-Vars, Typografie & Spacing, Grid & Mobile, Hilfslinien & Auflösung, Navigation | Layouts und Bereiche |

| Element                  |                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------- |
| Baum (links)             | Wählt den Geltungsbereich; orange Zahl = eigene Werte auf dieser Ebene                                 |
| Leiste „Du bearbeitest …“ | Wo die Änderung landet und für wen sie gilt                                                            |
| Gesperrte Zeile          | Kette endet über dem gewählten Bereich; Klick auf den Tab erklärt es, „unter … bearbeiten“ springt hoch |
| Orange Zahl am Tab       | Eigene Werte der Gruppe auf dieser Ebene                                                                |
| Orange Einstellung       | Eigener Wert hier · ✕ entfernt ihn, der Wert erbt wieder                                                |
| „geerbt von …“           | Woher der gezeigte Wert kommt                                                                           |
| „abweichend in …“        | Layouts/Bereiche unterhalb, die diese Einstellung selbst setzen                                         |
| Ebenen                   | Eine Einstellung über alle Layouts und Bereiche; fremde Überschreibungen dort entfernen                 |
| Auf Standard / Auf Global zurücksetzen | Global: Auslieferungswerte der Gruppe; Layout/Bereich: eigene Werte der Gruppe entfernen |

## Theme & CSS-Vars

Preset wählen (Dark, Hell, Lovelace, AMOLED, Glass, Material 3, Catppuccin, Liquid Glass …) und einzelne CSS-Variablen feinjustieren (App, Widget-Karte, Text, Akzentfarben).

### Hell/Dunkel-Umschaltung

Erste Karte in **Theme & CSS-Vars**, auf jeder Ebene. Legt fest, was zwischen hell und dunkel umschaltet — global für
alle, auf einem Layout/Bereich nur für diese Ebene:

| Quelle     |                                                                                                                                      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Fest       | Keine Umschaltung, es gilt das gewählte Design. `themeMode.frontend` wird ignoriert, der Sonne/Mond-Knopf im Header ist ausgeblendet |
| Datenpunkt | `aura.0.config.themeMode.frontend` (`dark`/`light`, leer = aus) bzw. der Sonne/Mond-Knopf im Header. Standard                        |
| Browser    | Hell/Dunkel-Einstellung des Geräts. Datenpunkt und Knopf schalten vorübergehend um, bis das System wieder wechselt                    |

Der Knopf im Header schreibt den Datenpunkt, er gilt also für alle Geräte. Gemeint ist „jetzt bitte das
andere“, kein Dauerzustand: wechselt das System selbst die Helligkeit, oder drückt man den Knopf zurück auf
das, was ohnehin angezeigt würde, wird der Datenpunkt geleert und die Automatik übernimmt wieder.

Beispiel: Layout „Wandtablet“ auf **Fest** + Design „Dunkel“ unter „Gemeinsam“ → bleibt dunkel, die übrigen
Layouts folgen weiter Datenpunkt bzw. Browser. Der Sonne/Mond-Knopf fehlt dann in diesem Layout. Die Designs je
Helligkeit stehen direkt darunter in der Design-Auswahl (Reiter Hell/Dunkel).

### Welches Design angezeigt wird

| Helligkeit verlangt? | Design                                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| nein                 | Reiter „Gemeinsam“: Bereich → Layout → Global, der engste gesetzte Wert gewinnt                                               |
| ja (Hell/Dunkel)     | je Ebene (Bereich, dann Layout): eigene Hälfte, sonst „Gemeinsam“ mit passender Helligkeit; zuletzt das globale Hell-/Dunkel-Paar |

### Hell und Dunkel getrennt einstellen

Preset-Raster und Variablen-Editor haben oben rechts einen Umschalter — global wie pro Layout und Bereich.

| Reiter    |                                                                          |
| --------- | ------------------------------------------------------------------------ |
| Gemeinsam | Gilt für beide Helligkeiten (die bisherigen Anpassungen liegen hier)      |
| Hell      | Gilt nur, solange ein helles Theme angezeigt wird                         |
| Dunkel    | Gilt nur, solange ein dunkles Theme angezeigt wird                        |

Im Preset-Raster bestimmt der Reiter, welche Hälfte des Paares das angeklickte Design wird (bei „Fest“ wird die Hälfte gespeichert und wirkt erst mit „Datenpunkt“ oder „Browser“). Im Variablen-Editor überschreiben die Werte auf „Hell"/„Dunkel" den gemeinsamen Wert; das Feld zeigt den geerbten Wert als Platzhalter. Ein Punkt am Reiter markiert Hälften, die etwas enthalten.

### Meine Themes

Eigene Gruppe **Meine Themes** in der Zeile „Global“.

Eigene Themes sind ein eingebautes Preset plus die angepassten Variablen. Gespeicherte Themes stehen überall zur Auswahl: im Preset-Raster, als Hell- oder Dunkel-Hälfte und in jeder Layout- oder Bereichs-Überschreibung.

| Aktion                   |                                                                                     |
| ------------------------ | ----------------------------------------------------------------------------------- |
| Aktuellen Stand speichern | Legt aus dem gerade angezeigten Design + Variablen ein eigenes Theme an              |
| Als eigenes Theme speichern | Knopf in „CSS-Variablen anpassen“ — speichert Design + Variablen der gewählten Hälfte, auch eines Layouts oder Bereichs |
| Hell/Dunkel              | Legt fest, für welche Hälfte des Browser-Syncs das Theme angeboten wird              |
| Verwenden                | Setzt das Theme global bzw. als passende Hälfte                                      |
| Duplizieren              | Kopie zum Weiterbauen                                                                |
| Exportieren / Importieren | JSON-Datei, auch zwischen zwei Installationen                                        |
| Löschen                  | Verwendungen fallen auf ein mitgeliefertes Design zurück                             |

## Typografie & Spacing

![](./assets/layouts-typo.png)

Schriftart, Schriftgrößen und Abstände.

| Option                       |                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------- |
| Schriftgröße                 | Alle Texte im Frontend                                                       |
| Symbole & Bedienelemente     | Tasten, Schalter, Symbole, Regler — leer = folgt der Schriftgröße           |
| Abstand / Innenabstand       | Lücke zwischen den Widgets, Rand innerhalb der Karte                         |

## Grid & Mobile

![](./assets/layouts-grid.png)

| Option                     |                                                      |
| -------------------------- | ---------------------------------------------------- |
| Rastergröße (Zeile/Spalte) | Zellgröße in px                                      |
| Mobile-Breakpoint          | Breite, ab der die mobile Einspaltenansicht greift   |
| Mobile-Spalten             | Spaltenzahl unter dem Mobile-Breakpoint (1–4, Vorgabe 1); breite Widgets belegen anteilig mehrere Spalten |
| Tablet-Breakpoint          | Fensterbreite, unter der Widgets in Tablet-Spalten fließen (Aus = Desktop-Raster, ggf. mit Scrollbalken); das Bereichs-Menü hat dort seine eigene „Platzierung auf Tablets“ |
| Tablet-Spalten             | Spaltenzahl im Tablet-Bereich (1–4); breite Widgets belegen anteilig mehrere Spalten |
| Spalten im Querformat      | Spaltenzahl im Tablet-Bereich, solange das Fenster quer liegt und nicht höher ist als „Querformat bis Höhe“ (Vorgabe 500 px) — Handy quer. Aus = Tablet-Spalten. Feste Spalten, die es dann nicht gibt, werden neu verteilt |
| Spalten füllen             | Wie Karten ohne feste Spalte verteilt werden, gilt für Tablet- und mehrspaltigen Mobile-Fluss (siehe unten) |
| Fensterbreite füllen       | Aus = feste Spaltenbreite (breites Fenster lässt rechts Platz, schmales scrollt). An = Spaltenzahl bleibt, die Widgets strecken sich auf die volle Fensterbreite; Höhen bleiben. Der Editor zeigt die Entwurfsansicht, mit [Wie im Frontend skalieren](./editor) die gestreckte |
| Entwurfsbreite             | Breite, auf die das Layout gestreckt wird. Auto = rechteste Widget-Kante aller Tabs des Bereichs |
| Jeder Tab füllt die Breite | Nur bei Entwurfsbreite Auto. An = jeder Tab nimmt seine eigene rechteste Kante als 100 % und füllt die Breite. Aus = der breiteste Tab gibt den Maßstab vor, schmalere lassen rechts Platz |
| Höchstens stauchen auf     | Schmaler als dieser Anteil der Entwurfsbreite wird nicht gestaucht, darunter wird gescrollt |
| Höchstens strecken auf     | Obergrenze für sehr breite Bildschirme (Aus = unbegrenzt) |
| Höhe                       | Nur bei „Fensterbreite füllen“. Fest = Zeilen behalten ihre Größe. Mitskalieren = Zeilen wachsen mit der Breite, Widgets behalten ihr Seitenverhältnis. Fensterhöhe füllen = Zeilen strecken sich, bis jeder Tab bis zum unteren Rand reicht (nie gestaucht, höhere Tabs scrollen) |

Breite und Höhe lassen sich auch je Tab festlegen: Editor → Tab-Einstellungen → **Raster füllt den Bildschirm**.

| Wert | Raster des Tabs |
| --- | --- |
| Wie Bereich | Einstellungen oben (Vorgabe); bei einem verknüpften Tab „Wie Original“ |
| An | Alle Widgets teilen sich die volle Breite und Höhe, ihre Größen gelten als Verhältnis. „Höchstens strecken auf“ gilt nicht; höhere Tabs scrollen |
| Aus | Festes Raster, kleine Widgets bleiben klein |

| Fensterbreite                        | Darstellung                                  |
| ------------------------------------ | -------------------------------------------- |
| unter Mobile-Breakpoint              | Mobile-Spalten                               |
| zwischen Mobile- und Tablet-Breakpoint | Tablet-Spalten (quer und niedrig: Spalten im Querformat) |
| darüber                              | Raster — fest oder auf Fensterbreite gestreckt, Höhe wahlweise mit |

| Spalten füllen | Verteilung | Spalten |
| -------------- | ---------- | ------- |
| Nach Anzahl    | Spalte mit den wenigsten Karten | fest |
| Nach Höhe      | niedrigste Spalte | fest |
| Kompakt        | nach Höhe, längste Karte gibt die Blockhöhe vor | so wenige wie nötig, Block mittig |

Im Reihenfolge-Panel angeordnete Karten bleiben in ihrer Spalte; „Spalten-Zuordnung zurücksetzen“ gibt sie der Verteilung zurück. Neu verteilt wird beim Öffnen des Tabs und bei geänderter Fensterbreite, nicht beim Aufklappen einer Karte.

## Verhalten

Nur in der Zeile **Global**.

| Option                              |                                                                   |
| ----------------------------------- | ----------------------------------------------------------------- |
| Sofortige Rückmeldung beim Schalten | Geschalteten Wert sofort anzeigen, ohne ioBroker-Echo abzuwarten  |
| Wizard Max-Datenpunkte              | Obergrenze der im Assistenten gescannten Datenpunkte              |

## Hilfslinien

![](./assets/layouts-guidelines.png)

Rote gestrichelte Linien im Editor zur Orientierung an einer Zielgröße (Breite/Höhe), optional auch im Frontend.

## Tab-Leiste

![](./assets/layouts-tabbar.png)

Darstellung der Tab-Leiste im Frontend.

| Option           |                                                                                                            |
| ---------------- | ---------------------------------------------------------------------------------------------------------- |
| Strich-Position  | Nur beim Tab-Stil `Unterstrich`: `Automatisch` legt den Strich bei der Leiste unten über den Tab, bei der Leiste oben darunter; `Oben`/`Unten` nageln ihn fest |
| Menü-Position    | Wo die Tabs in der Leiste sitzen: `Links`, `Mitte`, `Rechts` oder `Gleichmäßig`. Bei `Gleichmäßig` sind alle Tabs gleich breit und füllen die Leiste; die Markierung wird damit breiter als die Beschriftung, Menü-Elemente behalten ihre Breite am Rand. Auf schmalen Geräten kürzen lange Namen mit …, statt zu scrollen. Die Bereichsleiste (Bereichs-Menü oben/unten) kennt dieselbe Einstellung |

Die Leiste erscheint erst ab zwei sichtbaren Tabs. Ausgeblendete und deaktivierte Tabs zählen nicht mit — ein Bereich mit zwei Tabs, von denen einer ausgeblendet ist, zeigt keine Leiste. Ausnahmen: **Leiste schon ab einem Tab anzeigen** oder ein Menü-Element in der Leiste.

**Tableiste im Frontend ausblenden** schaltet die Leiste ganz ab — auch bei mehreren Tabs, Menü-Elementen oder „ab einem Tab anzeigen“. Die Tabs bleiben über ihre Adresse (`…/tab/<slug>`) erreichbar, etwa per Navigations-Widget. Ein Bereichs-Menü, das in der Tab-Leiste säße, wandert in den Header bzw. auf den schwebenden Knopf. Global, je Layout oder je Bereich einstellbar; im Editor bleibt die Leiste sichtbar.

## Tabs im Bereichs-Menü

Bereichs-Menü → **Tabs im Menü**: die Tabs eines Bereichs als Unterpunkte, ein Tipp springt direkt auf den Tab.

| Wert / Fall      |                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------- |
| `Aus`            | Nur Bereiche (Standard)                                                               |
| `Aufklappbar`    | Pfeil neben dem Bereich klappt auf/zu; der aktive Bereich ist offen. Klick auf den Namen öffnet den Standard-Tab |
| `Immer offen`    | Alle Bereiche zeigen ihre Tabs                                                        |
| Je Bereich       | Layouts → Bereich → Sichtbarkeit → **Tabs im Bereichs-Menü** (`Wie Layout` = erben)  |
| Angezeigt ab     | zwei sichtbaren Tabs; ausgeblendete und per Bedingung verborgene Tabs fehlen          |
| PIN              | Gesperrter Bereich lässt sich aufklappen, der Tab fragt beim Öffnen nach der PIN     |
| Wirkt nicht      | In der Bereichsleiste oben/unten und bei der Darstellung „Nur Icon“                  |

## Menü-Elemente

Header, Tab-Leiste und Bereichs-Menü tragen dieselbe Elementliste. Der Header wird unter [Frontend](./frontend) gepflegt, die beiden anderen in ihrem eigenen Abschnitt.

| Typ         |                                                                    |
| ----------- | ------------------------------------------------------------------ |
| Uhrzeit     | Zeit, Datum oder beides; eigenes Format möglich                    |
| Datenpunkt  | DP-Wert, optional durch ein HTML-Template (`{dp}`) formatiert      |
| Text        | Fester Text                                                        |
| Widget      | Beliebiges Widget — als Verweis auf ein vorhandenes Dashboard-Widget oder als eigene Instanz im Element |
| Rückkehr-Pause | Setzt die automatische Rückkehr für eine einstellbare Zeit aus; zeigt die Restzeit, zweites Tippen beendet die Pause |

| Option beim Typ *Widget* |                                                                  |
| ------------------------ | ---------------------------------------------------------------- |
| Quelle                   | `Vorhandenes Widget` (Verweis, ändert sich mit dem Original) oder `Eigenes Widget` (Instanz im Element) |
| Widget-Typ               | Vorausgewählt sind die Typen, die in eine Leiste passen; `Alle Typen anzeigen` hebt das auf |
| Größe                    | Startet auf der Größe, die der Widget-Typ auf einem Dashboard hat; in der Vorschau an der Ecke unten rechts pixelgenau ziehen, `Standardgröße` setzt zurück |
| Mit Karte                | Hintergrund und Rahmen zeichnen; ohne das sitzt das Widget blank in der Leiste |
| Vorschau                 | Das Element in genau der Box, die es im Menü bekommt. Bei `Eigenes Widget` öffnet der Pfeil daran dessen eigene Einstellungen |

Bedingungen, Badges, Klick-Aktionen und Popups eines Widgets gelten im Menü genauso wie auf dem Dashboard. Gruppen und Panels lassen sich nur als Verweis einbinden, nicht als eigene Instanz.

| Option beim Typ *Rückkehr-Pause* |                                                             |
| -------------------------------- | ----------------------------------------------------------- |
| Pausendauer                      | Minuten, die ein Tipp die Rückkehr aussetzt (1–1440)        |
| Darstellung                      | `Symbol und Text`, `Nur Symbol` oder `Nur Text`; bei `Nur Symbol` steht die Restzeit im Tooltip |
| Mit Hintergrund                  | Rahmen und Tönung zeichnen; ohne das bleibt nur Symbol bzw. Text |

Position: Header `Links`/`Rechts`, Tab-Leiste `L`/`M`/`R`, Bereichs-Menü `Oben`/`Unten`.

Ein neu hinzugefügtes Element ist offen; ein Klick auf die Zeile klappt sie zu und wieder auf. Die Darstellung (Layout) eines Widgets wird am Widget selbst eingestellt, nicht am Element.

## Navigation

Automatische Rückkehr zum Standard-Tab nach Inaktivität. Global, pro Layout oder pro Bereich einstellbar (Geltungsbereich links).

| Option | |
| --- | --- |
| Automatisch zum Standard-Tab zurückkehren | Schaltet die Rückkehr ein |
| Verzögerung | Inaktivität in Sekunden (5–3600) |

Ziel ist der Standard-Bereich des Layouts und dessen Standard-Tab. Als Aktivität zählen
Mausbewegung, Tastendruck, Klick, Tippen, Scrollen und Mausrad. Nicht zurückgekehrt wird,
solange ein Widget im Vollbild läuft.

| Ausnahme | |
| --- | --- |
| Einzelner Tab | Editor → Tab-Einstellungen → **Nie automatisch verlassen** |
| Ganzer Bereich | Geltungsbereich auf den Bereich stellen, Rückkehr dort ausschalten |
| Vorübergehend am Gerät | Element **Rückkehr-Pause** in Header, Tab-Leiste oder Bereichs-Menü |
| Per Datenpunkt | Siehe [Einstellungen → Rückkehr steuern](./settings#rückkehr-steuern) |

### Wischgesten

Mit dem Finger über das Dashboard wischen wechselt Tab oder Bereich. Global, pro Layout oder pro Bereich einstellbar.

| Option | |
| --- | --- |
| Wischgesten zum Wechseln | Schaltet die Gesten ein (Standard: aus) |
| Wischen links/rechts | `Tab wechseln` (Standard), `Bereich wechseln` oder `Aus` |
| Wischen hoch/runter | `Tab wechseln`, `Bereich wechseln` oder `Aus` (Standard) |
| Nach dem letzten wieder beim ersten beginnen | Umlauf am Ende der Liste |

| Verhalten | |
| --- | --- |
| Richtung | Nach links bzw. oben = weiter, nach rechts bzw. unten = zurück |
| Reihenfolge | Wie Tab-Leiste bzw. Bereichs-Menü; ausgeblendete, deaktivierte und per Bedingung verborgene Einträge werden übersprungen |
| Hoch/runter | Wechselt erst, wenn die Seite ganz oben bzw. ganz unten steht |
| Wirkt nicht | Im Header, in Tab-Leiste und Bereichs-Menü, in Popups, vom Bildschirmrand (System-Zurück), mit der Maus |
| Eigene Gesten | Schieberegler, Dimmer, Drehregler, Thermostat, Panels, Diashow, Karte und horizontal scrollende Inhalte behalten ihre Geste |
| Eigene Elemente ausnehmen | Attribut `data-swipe-ignore` (z. B. im HTML-Widget) |
| Bereich ausnehmen | Geltungsbereich auf den Bereich stellen, Wischgesten dort ausschalten |

## Icons

Woher die Geräte eines Layouts ihre Icons beziehen. Global oder pro Layout einstellbar (Geltungsbereich links); ein Bereich überschreibt das nicht.

| Option | |
| --- | --- |
| Icons für Offline-Geräte vorladen | Das Gerät lädt nach dem Start alle Icons des Layouts (auch anderer Tabs, Zustände, Popups) und behält sie lokal; es fragt nur noch Aura, nie die öffentlichen Iconify-Server |

| Icon-Vorrat | |
| --- | --- |
| Icons in diesem Layout | Was die Konfiguration des Geltungsbereichs an Icons enthält, davon: im Adapter vorhanden / noch nicht vorhanden |
| Jetzt vorladen | Lässt den Adapter die fehlenden Icons einmal aus dem Internet holen; was danach weiter fehlt, gibt es im Iconify-Katalog nicht |
| Fehlende Icons | Liste der IDs, die der Adapter noch nicht hat, mit Anzahl der Fundorte. Klick zeigt, wo das Icon verwendet wird; von dort führt ein Link zum Widget, Tab, Popup, Menü … |

| Verhalten | |
| --- | --- |
| Ohne Schalter | Icons werden beim ersten Anzeigen geholt — klein und schnell, richtig für Handys im Mobilfunk |
| Erster Start eines Geräts | Läuft noch mit dem öffentlichen Fallback; ab dem zweiten Start fragt das Gerät nur Aura |
| Adapter | `aura.0.info.iconCache` zeigt, welche Icons der Adapter selbst vorhält (Anzahl und Namen je Sammlung); jedes neue Icon steht im Log |

## Werte & Formatierung

Nur in der Zeile **Global** — gilt für alle Layouts und Widgets.

| Option                  |                                                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Dezimalstellen (global) | Standard-Nachkommastellen; pro Widget überschreibbar                                                                           |
| 1000er-Trennzeichen     | `Aus` · `1.234,5` · `1,234.5` · `1 234,5` · `1'234.5`; das Dezimaltrennzeichen wechselt passend mit; pro Widget überschreibbar |
| DP-Namen bereinigen     | Suffixe entfernen (z. B. `.STATE`, `.LEVEL`); optional Punkte durch Leerzeichen ersetzen                                       |

Beide Zahlen-Optionen lassen sich pro Widget, Zelle und Listen-Eintrag überschreiben. In den Widget-Optionen stehen sie zusammen mit der Einheit in einer Reihe: **Einheit · Dezimalstellen · 1000er**. Der Knopf `Global` neben den Dezimalstellen bzw. der Eintrag `Global` in der Auswahl bedeutet: globale Vorgabe verwenden.
