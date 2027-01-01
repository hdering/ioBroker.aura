# Dashboard-Editor

WYSIWYG-Editor für die Tabs und Widgets des gewählten Layouts. Widgets werden per Drag & Drop platziert und in der Größe verändert.

![](./assets/editor.png)

## Toolbar

| Element | |
| --- | --- |
| Layout-Auswahl | Aktives Layout zum Bearbeiten wählen |
| Neues Widget | Widget-Assistent öffnen |
| + Tab | Neuen Tab anlegen (Assistent) |
| Stift am Bereichs-Chip | Bereich umbenennen (Enter = übernehmen, Esc = verwerfen); die URL bleibt gleich |
| Papierkorb am Bereichs-Chip | Bereich löschen; enthält er noch Tabs, nennt die Rückfrage sie. Der einzige Bereich eines Layouts lässt sich nicht löschen |
| Importieren | Widget aus JSON-Export einfügen |
| Mobile-Reihenfolge | Reihenfolge der Widgets in der Einspaltenansicht; bei mehreren Mobile-Spalten wie die Tablet-Reihenfolge |
| Tablet-Reihenfolge | Spalten wie im Tablet-Bereich: Widgets per Drag oder Pfeilen in Spalte und Reihenfolge setzen, ⤢ = volle Breite über alle Spalten; ohne Zuordnung abwechselnd in der Mobile-Reihenfolge |
| Blöcke | Je Block eigene Spaltenzahl (1–4) über die Zahlen im Kopf, darunter die Breiten der Spalten (z. B. 2:1 = links zwei Drittel, rechts ein Drittel); „+ Block“ zwischen den Blöcken = dort neuen leeren Block einfügen, ▲ ▼ am Spaltenende = in den Block darüber/darunter, Verbinden-Knopf = mit dem Block darüber zusammenlegen |
| Anordnen | Nur auf Touch-Geräten: Widgets verschieben und in der Größe ändern, siehe [Auf dem Tablet anordnen](#auf-dem-tablet-anordnen) |
| Schloss | Bedienelemente der Widgets sperren (Standard) oder freigeben |
| Hilfslinien | Rote Ziellinien ein-/ausblenden |
| Datenpunkte ersetzen | Datenpunkt-Ids über alle Widgets suchen und ersetzen, siehe [Datenpunkte suchen & ersetzen](#datenpunkte-suchen-ersetzen) |
| Wie im Frontend skalieren | Nur bei „Fensterbreite füllen“ oder einem Tab mit „Raster füllt den Bildschirm“: Raster gestreckt wie im Frontend auf der Zielgröße der Hilfslinien (Breite × Höhe). Gespeichert wird weiter in Rasterzellen; beim Einschalten erklärt ein kurzer Hinweis darunter die Vorschau. Bei Höhe „Bildschirm füllen“ ändern sich beim Verschieben die angezeigten Höhen aller Widgets mit |
| Strg+Alt halten (Mac: ⌘+⌥) | Vorschau ohne Bearbeiten-Buttons |

## Bedienelemente sperren

Mit dem Schloss in der Toolbar sind die Widgets im Editor taub: ein Klick auf einen Schalter verschiebt die Kachel, statt die Lampe zu schalten. Standard ist gesperrt; die Einstellung merkt sich der Browser.

| Schloss | |
| --- | --- |
| Geschlossen (Standard) | Widgets lösen im Editor nichts aus — weder Datenpunkt-Schreibvorgänge noch Aktionen über den Adapter |
| Offen (rot) | Widgets verhalten sich wie im Frontend, Klicks schalten echte Geräte |

Gruppen und Panel-Stapel bleiben bedienbar, damit ihre Kinder auswählbar und verschiebbar sind — die Kinder selbst sind einzeln gesperrt.

## Auf dem Tablet anordnen

Auf Touch-Geräten ist das Raster gegen versehentliches Verschieben gesperrt, bis *Anordnen* aktiv ist.

| Geste | |
| --- | --- |
| Widget antippen | auswählen (blauer Rahmen) |
| Griff in der Mitte ziehen | verschieben |
| Ecke unten rechts ziehen | Größe ändern |
| Wischen auf dem Widget | Seite scrollen |
| Leere Rasterfläche antippen | Auswahl aufheben |

Kinder einer Gruppe werden einzeln angetippt; die Gruppe selbst über ihre Kopfzeile.

## Neues Widget

Ein Schritt: Datenpunkt wählen (Widget-Typ wird automatisch erkannt) oder Typ aus dem Katalog wählen. Doppelklick auf eine Kachel fügt direkt hinzu. Titel, Einheit und Layout danach im Widget-Editor.

![](./assets/editor-neues-widget.png)

Jedes Widget bietet über sein Menü (Chevron) `Bearbeiten`, `Bedingungen`, `Klick-Aktion`, `Exportieren`, `Hier duplizieren`, `Kopieren / Verschieben …` und `Löschen`.

## Kopieren / Verschieben

![](./assets/editor-kopieren-verschieben.png)

| Element | Wirkung |
| --- | --- |
| Hier duplizieren | Kopie an derselben Stelle (Tab bzw. Gruppe), ohne Dialog |
| Verschieben / Kopieren / Als Spiegel kopieren | Modus des Dialogs; der zuletzt gewählte bleibt |
| Als Spiegel kopieren | legt am Ziel ein [Spiegel-Widget](../widgets/spiegel) an, das das Original live zeigt; ausgegraut bei Widgets in Gruppen und Popups und bei Spiegeln |
| Ziel | jeder Tab (Tab-Ebene) und jede Gruppe in jedem Layout/Bereich, verschachtelte eingerückt, Popup-Views |
| Ziel suchen | filtert nach Tab- und Gruppennamen |
| ausgegraut | aktueller Ort (nur beim Verschieben), die Gruppe selbst und ihre Untergruppen, Panels und Gerätekarten |
| Doppelklick / Enter | führt die Aktion aus |

Die Zielgruppe wächst mit, die verlassene Gruppe schrumpft. Ein Schritt `Rückgängig` macht die ganze Aktion rückgängig.

## Datenpunkte suchen & ersetzen

![](./assets/editor-dp-ersetzen.png)

Aufruf: Editor-Toolbar (startet auf dem aktuellen Tab) · Übersicht › Widget-Referenzen auf fehlende DPs (`Datenpunkte ersetzen …` oder `Ersetzen …` je Zeile, vorbefüllt).

| Element | Wirkung |
| --- | --- |
| Genau dieser Datenpunkt | nur diese Id; `alias.0.licht-1` trifft nicht `alias.0.licht-10` |
| Ordner (Präfix) | Ordner und alles darunter: `alias.0.wohnzimmer.licht` → `alias.0.living.licht` |
| Überall / Layout: … / Tab: … | Bereich; Layout und Tab = die im Editor geöffneten (aus der Übersicht ausgegraut). Gruppen-Kinder zählen zu ihrem Tab, Popups nur bei „Überall“ |
| Fundstellen | Widget-Datenpunkt, alle Optionen, Listenzeilen, Chart-Reihen, Bindungen in Texten (`{alias.0.x}`, `{{ … }}`), Gruppen, Gerätekarten, Popups |
| unverändert | JSON-Pfad (`?soc`), Platzhalter (`{{dp}}`, `{mode}`), Text außerhalb von `{…}` |
| Häkchen | Fundstelle auslassen |
| ⚠ gelb | neue Id gibt es in ioBroker (noch) nicht – wird trotzdem ersetzt |
| Ersetzen | ein Schritt `Rückgängig`; wirksam nach `Speichern` |

Aus der Übersicht geöffnet:

![](./assets/editor-dp-ersetzen-uebersicht.png)

## Widget bearbeiten: Aufbau

Alle Bereiche starten eingeklappt; ein Bereich ohne Inhalt entfällt.

![](./assets/editor-widget-bearbeiten.png)

| Bereich | Inhalt |
| --- | --- |
| Name · Widget-Typ · Layout | immer oben |
| Darstellung / Erweitert | für alle Widgets gleich; Größe in Rasterzellen unter Erweitert |
| Sichtbare Felder | Schalter zum Ein-/Ausblenden einzelner Elemente, Zähler `an/gesamt` |
| Datenpunkte | alles mit eigenem Datenpunkt – samt Werten, Farbe, Icon |
| Einstellungen | Widget-Eigenes ohne Datenpunkt, nach Themen gegliedert |
| Optik | Größen, Farben, Stil, Farbschwellen des ganzen Widgets |
| Verhalten | Bestätigung, Schreibschutz, Animation |
| Status-Datenpunkte | immer zuletzt |

## Größe in Rasterzellen

`Bearbeiten` → **Erweitert** → `Breite` / `Höhe` — Alternative zum Ziehen an der Ecke.

| Element | Wirkung |
| --- | --- |
| Breite / Höhe | Eingabe übernehmen mit Enter oder beim Verlassen des Feldes; − / + wirkt sofort |
| Breite größer als das Raster | auf die Spaltenzahl gekürzt; ragt das Widget über den rechten Rand, rückt es nach links |
| überdeckte Widgets | rücken unter das Widget, wie beim Ziehen |
| ausgegraut | Höhe bei „Höhe automatisch an Inhalt anpassen“; beides bei Spiegel mit „Größe wie Quelle“, bei eingeklapptem Widget und außerhalb eines Rasters (z. B. Popup-Ansicht) |

Kinder einer Gruppe werden im Raster der Gruppe vergrößert; die Gruppe wächst mit.

## Datenpunkt wählen

Der Knopf mit dem Datenbank-Symbol neben einem Datenpunkt-Feld öffnet die Auswahl. Oben rechts wird zwischen Liste und Baum umgeschaltet; die Wahl merkt sich der Browser.

| Ansicht | |
| --- | --- |
| Liste | Flache Trefferliste, max. 250 Zeilen |
| Baum | Objektbaum wie im ioBroker-Reiter *Objekte*; Ordner zeigen Geräte-/Kanalnamen und die Anzahl darunter |

Such- und Filterfelder wirken in beiden Ansichten. Eine Suche klappt die Zweige mit Treffern selbst auf. In der Mehrfachauswahl wählt die Checkbox an einem Ordner alle Datenpunkte darunter.

![](./assets/dp-picker-baum.png)

## Icon wählen

Jedes Icon-Feld öffnet dieselbe Auswahl. Die Titelleiste verschiebt den Dialog.

![](./assets/icon-picker.png)

| Quelle | |
| --- | --- |
| Alle Quellen | Aura-Auswahl nach Kategorien und darunter jeder installierte Icon-Adapter mit seinen Gruppen; die Suche findet zusätzlich Icons aller Iconify-Sets |
| Im Projekt verwendete | Alle Icons, die in der Konfiguration schon vorkommen, häufigste zuerst; der Tooltip nennt die Anzahl |
| Aura (Iconify-Icons Lucide und MDI) | Nur die Auswahl, die Aura mitbringt. Markiert mit *offline*: der Aura-Server hält sie nach dem ersten Öffnen vor |
| Eigene Icons | Selbst hochgeladene Icons, siehe [Eigene Icons](#eigene-icons) |
| Installierte ioBroker-Adapter | Jeder installierte Icon-Adapter (`icons-mfd-svg`, `icons-material-png`, `vis-icontwo` …) und jedes vis-2-Iconset (z. B. *Vis 2 inventwo Iconset*) als eigene Quelle; links seine Ordner bzw. Pakete (*Einfarbig*, *Marken* …) |
| Iconify-Sets | Ein einzelnes Set, ohne Suche durchblätterbar; links seine Kategorien. Fehlt die Internetverbindung, wird die Gruppe ausgeblendet |

| Option | |
| --- | --- |
| Nur offline verfügbare | Nur Icons, die der Adapter schon vorhält, plus Adapter-Icons. Vorbelegt, wenn das Layout [Icons für Offline-Geräte vorladen](./layouts#icons) nutzt |
| Originalfarben | Unten beim aktuellen SVG-Icon: behält seine Farben. Bei bunten Sets vorbelegt |
| Einfärben | Beim Auswählen eines PNG/GIF-Icons: *Originalfarben* oder *In Icon-Farbe* (Farbregeln wirken; für einfarbige Sets wie Material PNG). Später unten beim aktuellen Icon umschaltbar |

| Adapter-Icons | |
| --- | --- |
| SVG | Wird in der Icon-Farbe gezeichnet, Farbregeln wirken |
| SVG mit Originalfarben, PNG, GIF ohne Einfärben | Eigene Farben; Icon-Farbe und Farbregeln wirken nicht |
| Adapter deinstalliert | Das Widget zeigt sein Standard-Icon |
| Lizenz | Die Icons liefert der installierte Adapter aus, Aura enthält keine davon. Es gelten die Bedingungen des Adapters (bei Icons8-Grafiken z. B. ein Link auf icons8.com) |

### Eigene Icons

Quelle **Eigene Icons** wählen.

![](./assets/icon-picker-own.png)

| | |
| --- | --- |
| Hochladen | `Hochladen…` oder Dateien in die Icon-Fläche ziehen; mehrere auf einmal |
| Dateien | SVG, PNG, GIF, WebP, je höchstens 512 KB |
| Ordner | optional (z. B. `meltem`); erscheint links als Gruppe. Vorbelegt mit dem gerade gewählten Ordner |
| Gleicher Name | Nachfrage: `Ersetzen` oder `Überspringen`. Ersetzte Icons ändern sich überall, wo sie verwendet werden |
| Farbe | Einfarbige SVGs nehmen die Icon-Farbe an, bunte behalten ihre Farben (je Datei erkannt); PNG/GIF wie bei Adapter-Icons |
| Löschen | `×` an der Kachel oder 🗑 unten beim aktuellen Icon. Die Nachfrage nennt, wie oft das Icon verwendet wird |
| Speicherort | Dateispeicher der Instanz, `aura.0.icons` (auch über Admin → Dateien erreichbar) |
| ID | `iob:aura/<ordner>/<datei>`, z. B. `iob:aura/meltem/stufe-1.svg` |
| Backup | Im heruntergeladenen Backup ([Einstellungen → Backup](./settings)) enthalten und beim Import zurückgeschrieben; ebenso im ioBroker-Backup (BackItUp). Nicht in den automatischen Backups |

## Vollbild

`Bearbeiten` → **Darstellung** → `Vollbild-Knopf`. Blendet einen Knopf in die Ecke der Kachel ein, der das Widget bildschirmfüllend öffnet.

| Option | |
| --- | --- |
| Vollbild-Knopf | Aus (Standard) / An |
| Position | `rechts oben` (Standard), `links oben`, `rechts unten` — umstellen, wenn das Widget dort selbst einen Wert zeigt |
| Bildschirmfüllend | Aus (Standard) / An — nutzt das Browser-Vollbild, Adress- und Taskleiste verschwinden. War die Seite schon im Vollbild (F11, Kiosk), bleibt sie es. iPhone: nicht möglich, öffnet im Fenster |

Auf Touch-Geräten ist der Knopf dauerhaft sichtbar, mit Maus erst beim Überfahren der Kachel. `Esc` oder das Kreuz schließt. Nicht bei `iFrame`, `Kamera` und `eCharts` — die haben ein eigenes Vollbild.

## Höhe an Inhalt anpassen

`Bearbeiten` → **Darstellung** → `Höhe automatisch an Inhalt anpassen`. Das Widget wird so hoch wie seine Zeilen bzw. Einträge; die eingestellte Höhe gilt dann nicht, die Breite bleibt frei.

| Widget | |
| --- | --- |
| Liste, JSON-Tabelle, Statusübersicht | ✓ |
| Dynamische Liste | ✓ (nicht Layout `Anzahl`) |
| Kalender | ✓ (nicht Layout `Custom`) |
| Zeitschaltuhr | ✓ (nicht Layout `Custom`) |
| Meldungen | ✓ (nicht Layout `Anzahl`) |
| Adapter-Logs | ✓ — wächst bis `Sichtbare Zeilen` |
| HTML | ✓ — das HTML meldet seine Höhe selbst; nicht bei eigenen Sandbox-Flags ohne `allow-scripts` |
| alle anderen | — (Inhalt skaliert mit der Kachel) |

Nicht für Widgets innerhalb einer Gruppe. Im Editor zeigt der Ziehgriff beim Vergrößern einen Hinweis.

## Einklappen

`Bearbeiten` → **Darstellung** → `Standardmäßig eingeklappt`. Das Widget startet als einzelne Zeile mit Icon und Titel; ein Tipp darauf klappt den Inhalt aus, die Widgets darunter rücken nach. Ausgeklappt sieht die Titelzeile genauso aus (Pfeil vorne, Icon und Titel an derselben Stelle, Titel fett); ein Tipp auf die Titelzeile oder den Pfeil klappt wieder ein. Schalter und Knöpfe in der Zeile behalten ihren Klick; im Editor klappt nur der Pfeil ein.

| Option | |
| --- | --- |
| Standardmäßig eingeklappt | Aus (Standard) / An |
| Position | Ecke des Einklapp-Knopfes im ausgeklappten Zustand: `rechts oben` (Standard), `links oben`, `rechts unten` — teilt er sich die Ecke mit dem Vollbild-Knopf, rückt er eine Stelle nach innen |
| Auch im Editor eingeklappt | Aus (Standard): im Editor bleibt das Widget ausgeklappt. An: auch der Editor zeigt nur die Kopfzeile, ein Klick klappt zum Bearbeiten aus |
| Kopplungsgruppe | Freier Name; einklappbare Widgets mit gleichem Namen reagieren aufeinander. Leer = keine Kopplung |
| Beim Ausklappen | `Andere zuklappen` (Standard): immer nur ein Widget der Gruppe offen. `Andere mitklappen`: die ganze Gruppe klappt gemeinsam auf und zu |

Eingeklappt ist die Karte so flach wie eine eingeklappte Gruppe (zwei Rasterzeilen im Standardraster), im Editor wie im Frontend. Ein Neuladen stellt den eingeklappten Zustand wieder her; die gespeicherte Höhe bleibt in beiden Ansichten unangetastet. Der Einklapp-Knopf folgt den Sichtbarkeitsregeln des Vollbild-Knopfes. Die [Gruppe](./../widgets/gruppe) behält ihre eigene Kopfzeile mit Pfeil. Nicht beim `Abschnittstitel` und nicht für Widgets innerhalb einer Gruppe.

## Klick-Aktions-Symbol

`Bearbeiten` → **Darstellung** → `Klick-Aktions-Symbol`. Ohne Klick-Aktion ausgegraut. Ein Tipp auf das Symbol führt die Aktion aus, eingeklappt auch ohne Aufklappen.

![](./assets/klick-aktion-symbol.png)

| Option | |
| --- | --- |
| Klick-Aktions-Symbol | An / Aus (Standard) |
| Position | `rechts oben` (Standard), `links oben`, `rechts unten` — neben Vollbild- und Einklapp-Knopf rückt es eine Stelle nach innen |
| Symbol | Standard je Aktion (Popup, Tab/Widget, externer Link) oder eigenes |

Dauerhaft sichtbar, nicht im Editor. Bei `iFrame` mit bedienbarem Inhalt immer an. Ein- und ausschalten geht auch direkt im Dialog `Klick-Aktion`.

## Datenpunkte in Link-URLs

Klick-Aktion `Link extern` und `iFrame-Popup`: Die URL darf Platzhalter enthalten — auch bei `Klick auf Zeile` in Listen.

| Platzhalter | Wert |
| --- | --- |
| `{dp}` | Datenpunkt der angeklickten Listenzeile bzw. des Widgets |
| `{adapter.0.id}` | beliebiger Datenpunkt |
| `{dp}#feld` | Feld eines JSON-Werts |

| Beispiel | Datenpunkt | Ergebnis |
| --- | --- | --- |
| `http://{dp}/` | `192.168.1.5` | `http://192.168.1.5/` |
| `{dp}` | `fritz.box:8080` | `http://fritz.box:8080/` |
| `https://{dp}:{0_userdata.0.port}` | `192.168.1.5`, `8443` | `https://192.168.1.5:8443/` |

Fehlt `http://`, wird es ergänzt. Leerer Wert = Klick tut nichts. Es kommt nur `http`/`https` heraus.

## Innenabstand je Widget

`Bearbeiten` → **Erweitert**. Überschreibt den Innenabstand des Layouts ([Layouts](./layouts#typografie-spacing) → Typografie & Spacing) nur für diese Karte — z. B. für schmale Leisten aus Chips oder Datumsfeldern.

| Option | |
| --- | --- |
| Innenabstand oben/unten | `0`–`64` px; leer = Wert des Layouts |
| Innenabstand links/rechts | `0`–`64` px; leer = Wert des Layouts |

Ausgegraut bei Typen ohne Innenabstand (Gruppe, Gerätekarte, Panels, iFrame, Karte, Diagramm-Vorlage, Abschnittstitel ohne Rahmen). `Höhe an Inhalt anpassen` rechnet mit dem eigenen Wert. Wird mit `Stil kopieren` übertragen; `Zurücksetzen` in **Erweitert** entfernt ihn.

## Hintergrundbild

`Bearbeiten` → **Erweitert** → `Hintergrundbild`. Liegt über der Hintergrundfarbe und unter dem Inhalt; mit `Transparent` zeigt die Karte nur das Bild. `Zurücksetzen` in **Erweitert** entfernt es zusammen mit den Farben.

| Option | |
| --- | --- |
| Quelle | URL, Pfad (`/vis.0/…`), `aura-file:` per Datei-Picker oder Data-URI — wie beim [Bild-Widget](../widgets/bild) |
| Farbe / Verlauf | statt eines Bildes CSS: `red`, `rgba(100,234,23,0.5)`, `linear-gradient(#e66465, #9198e5)`, `radial-gradient(…)` — eintippen oder per Paletten-Button zusammenstellen |
| Anpassung | `Füllen (zuschneiden)` (Standard), `Ganz zeigen`, `Strecken`, `Kacheln` |
| Ausrichtung | welcher Teil beim Zuschneiden sichtbar bleibt; Standard `Mitte` |
| Abdunkeln | `0`–`90 %`, dunkelt nur das Bild ab — für lesbaren Text auf hellen Bildern |

Nicht beim Abschnittstitel ohne Rahmen. Wird mit `Stil kopieren` übertragen. Für Popups: [Popups](./popups).

Hinter den Widgets eines Tabs, mit denselben Optionen:

| Ebene | Wo |
| --- | --- |
| Tab | Editor → Zahnrad am Tab → `Hintergrundbild` |
| Bereich | Editor → Zahnrad am Bereich, oder [Layouts](./layouts) → Bereich → Allgemein; gilt für Tabs ohne eigenes Bild |
| Layout | [Layouts](./layouts) → Allgemein; gilt für Tabs, deren Tab und Bereich keins haben |

Das Bild füllt die Fläche zwischen den Leisten und bleibt beim Scrollen stehen. Hinter einer PIN-Abfrage erscheint es erst nach dem Entsperren.

## Kopfzeile

`Bearbeiten` → **Darstellung** → `Kopfzeile` → `Bearbeiten…`. Titel und Icon des Widgets sowie zusätzliche Werte neben dem Titel, aufgeklappt in der Titelzeile des Widgets, eingeklappt in der Kopfzeile.

| Titel / Icon | |
| --- | --- |
| Icon | anzeigen an/aus, Icon, Farbe, Größe (Standard 20 px) |
| Titel | anzeigen an/aus, Farbe, Größe (leer = Größe des Widgets) |
| Position | Titel bzw. Icon in der Übersicht antippen oder ziehen, dann den Platz antippen — das Icon auf jeden der sechs Plätze |

Eine Bedingung, die Titel oder Icon färbt, geht der eigenen Farbe vor. Bei der Gruppe keine eigene Farbe/Größe.

![](./assets/kopfzeile-aufgeklappt.png)

![](./assets/kopfzeile-eingeklappt.png)

| Platz | |
| --- | --- |
| Zeile 1 Mitte / rechts | neben dem Titel |
| Zeile 2 links / Mitte / rechts | eigene Zeile, erscheint nur wenn belegt; die eingeklappte Karte wird eine Zeile höher |

| Quelle | |
| --- | --- |
| Datenpunkt | beliebiger Datenpunkt, optional Nachkommastellen und Einheit |
| Widget-Wert | `Hauptwert` (Einheit, Nachkommastellen und Faktor des Widgets); bei statischer und dynamischer Liste `Summe`, `Durchschnitt`, `Minimum`, `Maximum`, `Anzahl`, `Anzahl aktiv`; Thermostat `Soll`/`Ist`; Raumklima `Temperatur`, `Soll`, `Luftfeuchte`, `Luftdruck` und Zusatzwerte mit Datenpunkt; Layout `Custom` jede Zelle mit Datenpunkt (wie in der Zelle formatiert) |
| Text | Text mit [Bindings](../widgets/bindings), z. B. `PV {0_userdata.0.pv;round(0)} W`, `{dp}`, bei Listen `{active} von {count} an`; HTML wird unterstützt, z. B. `<img src="/mond/{0_userdata.0.mondphase}.png">` (Bilder so hoch wie die Schrift) |
| Klick-Aktion | Symbol der [Klick-Aktion](#klick-aktions-symbol) auf diesem Platz statt in der Kartenecke |

| Option | |
| --- | --- |
| Anzeigen | `immer` (Standard), `nur eingeklappt`, `nur aufgeklappt` |
| Icon | Icon, Farbe, Größe (Standard 13 px); ohne eigene Farbe wie der Text |
| Text | Textfarbe, Schriftgröße (Standard 12 px) |
| Nur anzeigen, wenn … | Bedingung wie bei [Markern](#marker-sichtbarkeit): leerer Datenpunkt = eigener Wert, bei Listen auch `Liste: Anzahl aktiv` usw. Ist sie nicht erfüllt, verschwindet das Element (eine leere Zeile 2 mit) |

Mehrere Elemente auf einem Platz stehen nebeneinander, Reihenfolge per Pfeil. Zu lange Werte werden gekürzt, der Titel zuerst. Neue Elemente über `+ Element hinzufügen`, den Platz wählt man am Element. In Layouts ohne eigene Titelzeile (z. B. `Kompakt`, `Minimal`, `Custom`) stehen die Werte auf der Höhe des Titels, Zeile 2 unter dem Inhalt. Liegt der Titel in einer gefüllten Kachel (Schalter, Fensterkontakt, Binärsensor, Zustandsbild im Layout `Kachel`), steht Zeile 1 über der Kachel.

## PIN-Schutz

Bereiche und Tabs lassen sich mit einer PIN sperren. Der Inhalt wird erst nach Eingabe des Codes gerendert — egal ob über Menü, Tab-Leiste, Widget-Klickaktion oder direkte URL.

| Option | |
| --- | --- |
| PIN | Auswahl einer benannten PIN (z. B. „Kinder“) oder **+ Neue PIN anlegen …** (Name + mindestens 4 Ziffern). **Kein PIN-Schutz** = offen. Bereich im Zahnrad des Bereichs-Chips, Tab im Zahnrad des Tabs |
| Offen lassen | Aus (Standard): sperrt beim Verlassen sofort wieder. An: bleibt bis zum Neuladen der Seite offen |
| Schloss-Symbol zeigen | An (Standard): gesperrte Einträge tragen ein Schloss im Bereichs-Menü bzw. in der Tab-Leiste. Aus: kein Symbol – die PIN wird trotzdem abgefragt |
| Marker und Bedingungen gesperrt zeigen | Aus (Standard): Bedingungen und Marker des Eintrags wirken erst nach dem Entsperren. An: sie wirken auch gesperrt – ihre Datenpunkt-IDs sind dann ohne PIN lesbar. Die Sammel-Zählung der Widgets erscheint weiterhin erst nach dem Entsperren |
| Über MCP bearbeitbar | Aus (Standard): der [KI-Zugriff](./mcp#pin-geschützte-bereiche-und-tabs) sieht nur die Struktur und darf nicht schreiben. An: liest und ändert den Inhalt. Erscheint, sobald eine PIN gewählt ist; vor dem ersten Speichern wird die Freigabe vorgemerkt |
| PIN entfernen | Hebt den Schutz auf. Der Adapter schreibt den Inhalt zurück in die Konfiguration und löscht den Tresor-Eintrag — in einem Schritt, ohne Speichern und ohne die PIN |

Ein gesperrter Bereich blendet auch seine Tabs aus der Tab-Leiste aus. Gesperrte Einträge tragen ein Schloss-Symbol, solange **Schloss-Symbol zeigen** an ist. Eine Bereichs-PIN schützt den ganzen Bereich; eine eigene PIN an einem Tab darin entfällt.

Die Prüfung läuft **serverseitig** im Adapter: PIN und geschützte Inhalte verlassen den Server erst, wenn der Code stimmt (scrypt-Hash, Rate-Limit gegen Durchprobieren). Der Editor sieht nur Name und Stellenzahl einer PIN, nie den Code.

### Zugriffsschutz (Admin)

Der Hauptpunkt **Zugriffsschutz** im Admin sammelt alle PINs an einer Stelle.

| Bereich | |
| --- | --- |
| Übersicht | Startseite: alle Bereiche, Tabs und Widgets mit PIN zum Ansehen, PIN beim Bedienen oder **Sichtbar für**, je Layout. Filter: nur Bereiche, Tabs oder Widgets (mit Anzahl), ein Layout, ein ioBroker-Benutzer oder eine Gruppe (beim Benutzer zählen auch seine Gruppen). Was im gewählten Modus nicht gilt, ist durchgestrichen. Ein Klick auf den Namen öffnet den Teil der Seite, in dem es eingestellt wird, der Pfeil die Stelle im Editor. Layouts selbst lassen sich nicht einschränken |
| PINs | Anlegen, umbenennen, **PIN ändern**, löschen. **Gilt für** listet die Bereiche, Tabs und Widgets, die sie nutzen. Eine geänderte PIN gilt sofort überall, ohne Speichern. Löschen geht erst, wenn nichts sie mehr nutzt |
| Bereiche und Tabs | Alle Layouts › Bereiche › Tabs mit PIN-Auswahl, **Offen lassen**, **Schloss zeigen** und **PIN entfernen**. **Nur geschützte zeigen** blendet freie Ansichten aus. Zuweisungen werden mit **Speichern** übernommen |
| Geschützte Widgets | Jedes Widget mit eigener PIN, auch in Popups und Gruppen-Vorlagen: **Anzeige** (PIN, offen bis Tab-Wechsel oder Neuladen) und **Bedienung** (PIN, welche Aktionen bzw. Datenpunkte, wie lange offen; Alarmanlage: Scharf-/Unscharfschalten). Nur Übersicht — einstellen im Widget-Menü › Zugriffsschutz; der Knopf springt zum Widget im Editor bzw. ins Popup |

![Geschützte Widgets](./assets/access-widgets.png)

Bestehende PINs werden beim Update automatisch zu benannten PINs (Name = Bereich bzw. Tab). Früher verknüpfte Ansichten teilen sich danach eine PIN. Gleiche, aber getrennt eingegebene Codes bleiben getrennte PINs — in der Tabelle einer PIN zuweisen und die leere löschen.

::: tip
Die Datenpunkt-**Werte** eines Bereichs laufen nach dem Entsperren über die normale Socket-Verbindung; die zugehörigen Datenpunkt-IDs erfährt ein nicht entsperrter Client aber nicht. Für echte Vertraulichkeit einzelner Datenpunkte zusätzlich ioBroker-Benutzer/ACL nutzen.
:::

### Ausnahmen von einer PIN

Unter **Zugriffsschutz › PINs erstellen** hat jede PIN eine Liste **Ausgenommen**. Wer darauf steht, wird nach dieser PIN nicht gefragt: Bereiche, Tabs und Widgets öffnen sich von selbst, die Bedienung ist frei, das Schloss fehlt. Alle anderen Geräte fragen weiter. Änderungen gelten sofort, ohne **Speichern**.

| Ausgenommen | Gilt | Voraussetzung |
| --- | --- | --- |
| Gerät | in jedem Modus | aus **Verbundene Geräte** gewählt |
| ioBroker-Gruppe oder -Benutzer | in den Modi **Nur ioBroker-Benutzer** und **Beides** | Anmeldung an der Web-Instanz (`/aura/`) |

![Vertraute Geräte](./assets/access-devices.png)

| Vertraute Geräte | |
| --- | --- |
| + Verbundenes Gerät auswählen | Geräte aus **Einstellungen › Verbundene Geräte**, zuletzt gesehene zuerst; auch direkt an der PIN unter **Ausgenommen** |
| wartet auf das Gerät | Vertraut, sobald das Gerät Aura öffnet (innerhalb von 7 Tagen); ist es gerade offen, sofort |
| nicht abgeholt | Die 7 Tage sind um – Gerät erneut auswählen |
| Vertrauen entziehen | Von jedem Gerät aus; danach fragt dort wieder jede PIN |
| Dieses Gerät | Der Browser, in dem du gerade bist |

- Vertraut wird einem Browser, nicht der Client-ID: nach dem Löschen der Browserdaten Vertrauen entziehen und das Gerät neu auswählen.
- Bleibt es bei „wartet auf das Gerät“, obwohl Aura dort offen ist: auf dem Gerät selbst das Backend öffnen und **(Dieses Gerät)** wählen.
- Das Tastenfeld der Alarmanlage (Scharf- und Unscharfschalten) fragt immer.
- **Sichtbar für** und **Nur lesen** gelten auch für Ausgenommene.
- Administratoren werden gefragt, solange sie nicht selbst auf der Liste stehen.
- Bei Ausgenommenen erscheint **Vor dem Schalten bestätigen** wieder, falls eingeschaltet.
- Ansichten mit „Bisherige PIN“ (ohne Namen) haben keine Ausnahmen – erst eine benannte PIN zuweisen.

### PIN-Schutz für Widgets und Aktionen

Widget-Menü › **Zugriffsschutz**, zwei unabhängige Teile. Ist einer davon aktiv, ist der Menüpunkt markiert. Beide nutzen die benannten PINs aus **Zugriffsschutz**.

**Anzeige schützen** — bis zur PIN zeigt das Widget nur ein Schloss. Titel, Datenpunkte und Einstellungen liegen im Tresor des Adapters, nicht in der Konfiguration.

![Gesperrtes Widget](./assets/pin-widget-locked.png)

| Option | |
| --- | --- |
| PIN | Benannte PIN oder **+ Neue PIN anlegen …**; wirksam nach **Speichern** |
| Bis zum Neuladen offen lassen | Aus (Standard): sperrt beim Tab-Wechsel wieder |
| PIN entfernen | Hebt den Schutz sofort auf, ohne Speichern |

Nur für Widgets direkt in einem Tab — nicht in Gruppen, Popups oder Vorlagen. Hat der Tab oder Bereich schon eine PIN, schützt sie das Widget mit; die Option ist dann ausgegraut.

**Bedienung schützen** — das Widget bleibt sichtbar; Schalten, Drücken, Verstellen (auch im Klick-Popup) fragt erst die PIN ab.

![PIN-Abfrage eines Widgets](./assets/pin-widget-keypad.png)

| Option | |
| --- | --- |
| PIN | Benannte PIN oder **+ Neue PIN anlegen …** |
| PIN entfernen | Hebt den Schutz auf (wirksam nach **Speichern**) |
| Nach Eingabe offen | **Jedes Mal fragen** · **Für einige Sekunden** (Standard 30 s) · **Bis zum Tab-Wechsel** · **Bis zum Neuladen**. Gilt für alle Widgets mit derselben PIN |
| Gilt für | **Alle Aktionen des Widgets** · **Nur diese Aktionen** · **Nur Schreiben auf diese Datenpunkte** |
| Schloss am Widget zeigen | Schloss unten rechts; offen, solange die PIN gilt |

| Nur diese Aktionen | |
| --- | --- |
| Schalter | Einschalten, Ausschalten — z. B. nur das Öffnen des Garagentors |
| Rollladen | Öffnen/Hoch, Schließen/Runter, Stopp, Position setzen, Lamellen |
| Dimmer | Ein/Aus, Helligkeit |
| Auswahlfeld (Enum) | jeder Eintrag einzeln (nicht bei Werten aus einem JSON-Datenpunkt) |

**Nur Schreiben auf diese Datenpunkte** zeigt zu jedem Datenpunkt den Namen der Zeile bzw. Serie — so lassen sich in einer Liste einzelne Zeilen schützen.

- Ein Regler, der während der Abfrage weiterbewegt wird, schreibt nach der PIN nur seinen letzten Wert.
- **Jedes Mal fragen** lässt 3 s Luft, damit ein Ziehen am Regler oder ein Impuls mit Rücksetzen eine Abfrage bleibt.
- Geschützt ist jede Bedienung des Widgets: auch Kamera-Tasten und Gegensprechen, Szenen (Auslösen, Bearbeiten), Hinweise der Statusübersicht (Quittieren, Ignorieren …), Skripte starten/stoppen, Adapter neu starten/aktualisieren, Ansagen, Zeitpläne der Zeitschaltuhr, Gruppen-Schalten, Schreiben aus HTML-Widgets und Web-Komponenten.
- Nicht geschützt: eigenes JavaScript (CSS & JS) und `sendTo` von Web-Komponenten (sie lesen damit auch Daten).
- Mit PIN entfällt die Rückfrage **Vor dem Schalten bestätigen**.
- Eine PIN an einer Gruppe schützt alle Widgets darin; ein Widget mit eigener PIN fragt zusätzlich seine ab.
- Nutzen Anzeige und Bedienung dieselbe PIN, öffnet eine Eingabe beides.
- **Zugriffsschutz** listet unter **Gilt für** auch diese Widgets; eine benutzte PIN lässt sich nicht löschen.
- Fehlversuche zählen pro PIN, nicht pro Widget.

::: warning
**Bedienung schützen** schützt die Bedienung im Dashboard, nicht den Datenpunkt — andere Wege zu ioBroker (Skripte, Admin, andere Visualisierungen) bleiben offen.
:::

## Sichtbarkeit je ioBroker-Benutzer

Ein Dashboard für die ganze Familie: Bereiche und Tabs lassen sich auf ioBroker-Benutzer und -Gruppen beschränken, zum Beispiel sehen die Kinder den Alarm-Tab gar nicht. Pro Benutzer oder Gruppe lassen sich außerdem ein Start-Layout und **Nur lesen** festlegen.

**Voraussetzung:** AURA wird über die Web-Instanz geöffnet (`http://<host>:8082/aura/`, siehe Instanz-Einstellungen › Web-Adapter-Erweiterung), in der Web-Instanz ist **Authentifizierung** eingeschaltet, und AURA läuft auf demselben Rechner wie die Web-Instanz. Nur dann weiß AURA, wer angemeldet ist. Die Web-Instanz lädt die Erweiterung nur beim Start. Startet sie nach dem AURA-Update nicht von selbst neu, einmal von Hand neu starten.

Oben unter **Zugriffsschutz** wählst du, womit AURA schützt:

| Schutz über | Backend | PINs auf Ansichten | Regeln je ioBroker-Benutzer |
| --- | --- | --- | --- |
| **Nur PIN** (Standard, wie bisher) | Admin-PIN | gelten | gelten nicht |
| **Nur ioBroker-Benutzer** | nur Mitglieder der ioBroker-Gruppe **administrator**, der Admin-PIN wird abgelehnt | gelten nicht: wer eine Ansicht sehen darf, öffnet sie ohne PIN | gelten |
| **Beides** | Admin-PIN oder ioBroker-Administrator | gelten | gelten |

Was im gewählten Modus nicht gilt, bleibt gespeichert und gilt wieder, sobald du zurückschaltest. Aktions-PINs (Bestätigung beim Schalten) gelten in jedem Modus. Im Modus **Nur PIN** sind eingeschränkte Bereiche und Tabs wieder für alle sichtbar, die Regeln bleiben aber an ihnen stehen.

**Nur ioBroker-Benutzer** lässt sich nur wählen, wenn du gerade über die Web-Instanz als ioBroker-Administrator angemeldet bist. Die Anmeldeseite des Backends zeigt dann **Als … anmelden**, bzw. öffnet das Backend für einen Administrator direkt. Kommst du nicht mehr hinein, etwa weil die Anmeldung der Web-Instanz abgeschaltet wurde: in den Instanz-Einstellungen von AURA **Admin-PIN beim nächsten Start zurücksetzen**. Dann gilt wieder **Beides**, und das Backend fragt nach einem neuen Admin-PIN.

**Anmeldung an der Web-Instanz:** Die Regeln je Benutzer brauchen eine Anmeldung bei ioBroker, und die gibt es nur über eine Web-Instanz mit eingeschalteter Authentifizierung. Fehlt sie (keine Web-Instanz eingetragen, Instanz nicht vorhanden oder ohne Anmeldung), zeigt **Schutz über** einen Hinweis, und in den Modi **Beides** und **Nur ioBroker-Benutzer** schreibt AURA beim Start und beim Umschalten eine Warnung ins ioBroker-Log. **Beides** bleibt trotzdem wählbar, etwa um die Regeln vorzubereiten. Ohne Anmeldung ist aber jeder Besucher anonym und sieht nichts von dem, was **Sichtbar für** einschränkt.

Die Regeln stellst du ebenfalls unter **Zugriffsschutz** ein:

| Karte | |
| --- | --- |
| Benutzer und Gruppen | Alle ioBroker-Gruppen und -Benutzer in je einer Karte; bei einer Gruppe stehen ihre Mitglieder, bei einem Benutzer seine Gruppen. **Start-Layout**: welches Layout beim Öffnen erscheint. **Nur lesen**: Werte sehen, aber nichts schalten. Wird sofort gespeichert |
| Sichtbar für | Jeder Bereich und Tab. Ohne Auswahl sieht ihn jeder; mit Auswahl nur die genannten Benutzer und die Mitglieder der genannten Gruppen. Wird mit **Speichern** übernommen |

Wer was sieht:

- Die Regeln gelten im Frontend für alle, auch für Mitglieder der Gruppe **administrator** und den Benutzer **admin**. Im Backend sehen und bearbeiten Administratoren alles. Administratoren sind nie **Nur lesen**.
- Ohne Anmeldung (eigener Port 8095, Web-Instanz ohne Authentifizierung) sieht man nur Bereiche und Tabs ohne Einschränkung.
- Ein Tab in einem eingeschränkten Bereich ist nur für die sichtbar, die den Bereich sehen. Er kann den Kreis weiter einengen, aber nicht erweitern.
- Mit zusätzlicher PIN öffnet sich ein Bereich oder Tab erst nach der PIN. Wer ihn nicht sehen darf, kann ihn auch mit der richtigen PIN nicht öffnen.

**Gesperrtes mit Schloss zeigen:** Unter **Zugriffsschutz › Schutz über** (nur in den Modi **Nur ioBroker-Benutzer** und **Beides**). Aus (Standard): Was ein Benutzer nicht sehen darf, fehlt bei ihm ganz. An: Bereiche und Tabs stehen mit Schloss im Menü und in der Tab-Leiste, beim Öffnen erscheint „Keine Berechtigung“ mit dem Namen, mit dem man angemeldet ist; ein Widget wird an seinem Platz zur Kachel mit Schloss und seinem Titel. Den Inhalt bekommt der Benutzer weiter nicht, Name, Symbol und Widget-Titel sieht dann aber jeder.

**Einzelne Widgets:** Im Widget-Menü unter **Zugriffsschutz › Sichtbar für** lässt sich ein Widget auf Benutzer und Gruppen beschränken (nur in den Modi **Nur ioBroker-Benutzer** und **Beides**). Das geht für Widgets direkt im Tab, nicht in Gruppen oder Popups. Wer es nicht sehen darf, bekommt das Widget gar nicht; sein Platz bleibt im Raster frei. Die Übersicht **Sichtbar für** zeigt solche Widgets unter ihrem Tab.

**Start-Layout:** gilt nur, wenn die Adresse kein Layout nennt (also `…/aura/`). Ein Gerät mit fester Adresse, etwa das Lesezeichen eines Wandtablets, oder ein Befehl über `navigate.target` geht vor. Hat der Benutzer selbst kein Start-Layout, gilt das der ersten seiner Gruppen, die eines hat.

**Nur lesen:** kommt automatisch, wenn keine Gruppe des Benutzers in ioBroker Schreibrechte auf Datenpunkte hat (Gruppen-Rechte, „Zustände schreiben“). Der Schalter in AURA kann zusätzlich sperren. Unten links erscheint dann ein Schloss mit **Nur lesen**; drückt man trotzdem einen Schalter, sagt der Hinweis kurz, warum nichts passiert.

::: tip Wirklich geschützt
Eingeschränkte Bereiche und Tabs liegen wie PIN-Inhalte im Tresor des Adapters. Der Konfigurations-Datenpunkt enthält für sie nur einen leeren Platzhalter, und der Browser bekommt nur, was der angemeldete Benutzer sehen darf. Auch der localStorage des Browsers behält sie nicht. **Nur lesen** sperrt die Bedienung in AURA. Fest ist das Schreibverbot erst über die ioBroker-Rechte der Gruppe, denn die prüft die Web-Instanz bei jedem Schreiben.
:::

## Bedingungen & Marker: Wertquelle

Auswahl im Datenpunkt-Feld einer Klausel bzw. eines Markers. Bleibt das Feld leer, gilt der Haupt-Datenpunkt des Widgets.

| Quelle | Wert |
| --- | --- |
| Datenpunkt | Angegebene State-ID (leer = Haupt-Datenpunkt) |
| Liste: ein Eintrag / alle Einträge / kein Eintrag | Klausel gegen jeden Listeneintrag geprüft |
| Liste: Anzahl / Anzahl aktiv | Einträge gesamt / aktive Einträge (> 0, true, nicht leer) |
| Liste: Summe / Durchschnitt / Minimum / Maximum | Zahl-Aggregat über die Listenwerte |

Listen-Quellen stehen bei `Liste` und `Dynamische Liste` zur Verfügung. Das Quellen-Auswahlfeld erscheint nur dort — bei allen anderen Widgets gibt es nur das Datenpunkt-Feld, dessen leerer Zustand den Haupt-Datenpunkt bedeutet. Gruppen, Tabs und Bereiche haben keinen Haupt-Datenpunkt; dort muss die Klausel einen Datenpunkt nennen.

## Bedingungen & Marker: Operatoren

| Operator | Trifft zu wenn |
| --- | --- |
| `=` / `≠` / `>` / `≥` / `<` / `≤` | Vergleich gegen Wert oder zweiten Datenpunkt |
| enthält | Wert enthält den Text |
| Ist wahr / Ist falsch | Wert ist `true`/`1` bzw. `false`/`0` |
| Ist aktiv / Ist inaktiv | Wert ist `> 0`, `true` oder nicht leer — bzw. das Gegenteil |
| Hat sich geändert | Datenpunkt liefert einen neuen Wert — egal welchen |

`Hat sich geändert` beschreibt den Moment des Wechsels, nicht einen Zustand: Die Klausel ist nur für die eine Auswertung direkt nach dem neuen Wert erfüllt. Sie steht in Widget-Bedingungen zur Verfügung und ist für `Widget neu laden` gedacht — nicht für Marker, Zellenregeln oder Tab-Bedingungen.

## Bedingungen: Klauseln verknüpfen

Die Schaltfläche links an jeder Klausel ab der zweiten schaltet deren Verknüpfung zur Zeile darüber — jede Zeile für sich, `UND` und `ODER` dürfen gemischt werden. Die erste Zeile trägt `WENN`.

| | |
| --- | --- |
| `UND` / `ODER` | Verknüpfung dieser Zeile mit der darüber |
| `(` | Klammer: fasst diese Zeile mit den benachbarten geklammerten zusammen. Zweiter Klick auf eine Zeile innerhalb der Klammer beginnt dort eine neue, dritter hebt sie auf |
| Ergibt … | Vorschau des ganzen Ausdrucks, erscheint sobald gemischt oder geklammert wird |

`UND` bindet stärker als `ODER`: `A UND B ODER C` heißt `(A UND B) ODER C`. Für eine andere Reihenfolge die Klammer nutzen. Eine Klammerebene, Klammern können nicht verschachtelt werden.

Gilt für Widget-, Tab- und Bereichs-Bedingungen, Zellen- und Zeilenregeln sowie Marker. Bedingungen, die vor dieser Version gespeichert wurden, behalten ihre Bedeutung — sie hatten eine gemeinsame Verknüpfung für alle Zeilen.

## Bedingungen: Effekte

Alles unterhalb der Klauseln greift, wenn die Regel zutrifft.

| Effekt | Wirkung |
| --- | --- |
| Stil wenn aktiv | die ganze Karte: Akzent, Hintergrund, Rahmen, Rahmenbreite, Eckenradius, Deckkraft, Text, Text 2, Fett, Kursiv |
| Elemente | je Element: Sichtbarkeit, Text bzw. Icon, Textgröße, Farbe, Schriftschnitt, Effekt |
| Effekt | `Pulsieren` · `Blinken` · `Nur Rand pulsiert` · `Leuchten` · `Wackeln` — daneben die Geschwindigkeit (`langsam` · `normal` · `schnell`) |
| Widget neu laden | Widget wird neu aufgebaut — eingebettete Inhalte laden erneut |
| Sichtbarkeit steuern | `Ausblenden wenn erfüllt` · `Nur anzeigen wenn erfüllt`, optional mit Nachrücken |
| Widget deaktivieren | grau hinterlegt, Bedienelemente und Klick-Aktion gesperrt, keine Schreibzugriffe; nur im Frontend |
| Tab deaktivieren | (Tab-Bedingung) Tab bleibt in der Leiste, grau, lässt sich nicht öffnen; nur im Frontend |
| Bereich deaktivieren | (Bereichs-Bedingung) Eintrag bleibt im Bereichs-Menü, grau, lässt sich nicht öffnen |

**Tab- und Bereichs-Bedingungen** (Zahnrad am Tab bzw. am Bereichs-Chip → *Bedingungen*):

| Farbe | Wirkung am Eintrag |
| --- | --- |
| Akzent | Icon — auch wenn der Eintrag nicht aktiv ist; beim aktiven Eintrag zusätzlich Text bzw. Unterstrich/Pille |
| Hintergrund | Hinterlegung des Eintrags |
| Text | Beschriftung (und Icon, wenn kein Akzent gesetzt ist) |

`Nur Rand pulsiert` lässt den Inhalt lesbar und pulst nur einen Ring um die Karte. Die **Rand-Farbe**
steht direkt unter der Auswahl; ohne sie nimmt der Ring die Rahmenfarbe der Regel, sonst den Akzent.
`Pulsieren` und `Blinken` blenden dagegen die ganze Karte ab — also auch das, was sie anzeigt.
`Leuchten` legt einen ruhigen Schein in der **Leucht-Farbe** um die Karte. Tabs und Bereiche kennen
dieselben Effekte und unter **Elemente** zusätzlich einen eigenen Effekt für **Beschriftung** und **Icon**
(alle Element-Effekte außer `Aufblitzen bei Änderung` — ein Tab hat keinen eigenen Wert; eine
Geschwindigkeit aus einem `Datenpunkt` braucht dort einen ausgewählten Datenpunkt).

| Effekt auf ein Element | Wirkung | Wo |
| --- | --- | --- |
| `Pulsieren` · `Blinken` | blendet das Element ab | überall |
| `Leuchten` | ruhiger Schein in der Farbe des Elements, ohne Bewegung | überall |
| `Drehen` · `Drehen (gegen Uhrzeigersinn)` | dreht sich fortlaufend — z. B. Lüfter, Pumpe | nur Icon (bzw. Zelle) |
| `Wenden` | dreht sich um die senkrechte Achse wie eine Münze | nur Icon (bzw. Zelle) |
| `Wackeln` | kurzes Rütteln, dann Pause | überall |
| `Farbwechsel` | wechselt zwischen eigener Farbe und der **zweiten Farbe** (Standard Rot) — bleibt lesbar | überall |
| `Herzschlag` | zwei kurze Schläge in der Größe, dann Pause | überall |
| `Markierung` | Textmarker hinter dem Text in der **Effekt-Farbe** (Standard Gelb), ohne Bewegung | überall |
| `Aufblitzen bei Änderung` | leuchtet einmal kurz auf, sobald sich der eigene Wert ändert | überall |
| `Wechseltext` | eigener Text und der eingetragene Text wechseln sich ab | nur Titel, Wert, Name |
| `Lauftext` | zu langer Text läuft hin und her; passt er, steht er still | nur Titel, Wert, Name |

| Geschwindigkeit `Datenpunkt` | Wirkung |
| --- | --- |
| Datenpunkt | sein Wert bestimmt das Tempo; leer = eigener Wert, in Listen auch `{{parent}}.…` |
| Wert für volle Geschwindigkeit | Standard `100`; dort läuft der Effekt `schnell`, bei der Hälfte `normal`, darunter langsamer (höchstens 8 × langsamer) |
| `0` oder kleiner | Effekt hält an |

Nur bei Effekten auf ein Element (auch Beschriftung und Icon eines Tabs oder Bereichs); die Karte und
der ganze Tab-/Bereichs-Eintrag kennen die drei Stufen.

`Leuchten` und `Markierung` haben keine Geschwindigkeit. Mit „Bewegung reduzieren“ im System stehen
`Drehen`, `Wenden`, `Wackeln`, `Herzschlag` und `Lauftext` still.

Rahmenbreite, Eckenradius und Deckkraft sind Auswahllisten; ein von Hand eingetragener Wert bleibt
als zusätzlicher Eintrag stehen. **Deckkraft** blendet die ganze Karte ab, Inhalt eingeschlossen —
soll nur eine Fläche durchscheinen, gehört das als Alpha in die Farbe selbst. Beides zusammen
multipliziert sich.

## Bedingungen: Elemente

Rechts im Regel-Panel steht ein Block je Element — **Titel**, **Icon**, **Wert**. Darin liegt alles über
dieses eine Element beisammen: ob es zu sehen ist, was es zeigt, wie es aussieht. Die Farben unter
„Stil wenn aktiv" sind dagegen CSS-Variablen und treffen alles, was das Widget zeichnet.

| Feld | |
| --- | --- |
| Sichtbar | `unverändert` · `anpassen` · `ausblenden` — die einzige Stelle zum Ausblenden |
| Text | bei `Titel` und `Wert`, sobald `anpassen` gewählt ist; `[[dp]]` wird live aufgelöst. Beim Wert entfällt dann die Einheit |
| Icon · Größe | bei `Icon`, sobald `anpassen` gewählt ist |
| Textgröße · Textfarbe · Fett · Kursiv | bei `Titel` und `Wert`; Textgröße in px, leer lässt die Größe des Widgets |
| Icon-Farbe | bei `Icon` — ein Icon ist eine Grafik, Schriftschnitt tut ihm nichts |

Die Farbe hängt **nicht** an `anpassen`: ein Element einzufärben soll es nicht zugleich sichtbar
schalten. Nur bei `ausblenden` entfällt sie — dann gibt es nichts zu färben. Ein Zurückstellen auf
`unverändert` verwirft Text bzw. Icon, sonst würde hinter dem Wort doch etwas überschrieben.

Angeboten werden nur Elemente, die der Widget-Typ auch hat — die [Karte](../widgets/karte) etwa hat
weder Titel noch Icon. Eine Regel darf mehrere Elemente gleichzeitig anfassen.

Was eine Regel setzt, gilt nur für die Anzeige: gespeichert bleibt die Einstellung des Widgets, und
trifft die Regel nicht mehr zu, steht wieder das Original da. Leere Felder zeigen als Platzhalter, was
das Widget heute anzeigt — den aktuellen Titel, das aktuelle Icon (ausgegraut), die aktuelle Größe.

Im [Custom-Layout](../widgets/custom-layout) wirkt `Sichtbar: ausblenden` auch auf die Titel-Zelle,
obwohl die sonst unabhängig von `showTitle` platziert wird.

## Bedingungen: Vorrang

| Stufe | Quelle |
| --- | --- |
| 1 | Widget-Einstellungen (Icon, Farben, Farbschwellen, Werte-Zuordnung) |
| 2 | Widget-Bedingungen, in Reihenfolge |
| 3 | Listenweite Zeilen-Regeln, in Reihenfolge |
| 4 | Regeln am einzelnen Eintrag bzw. an der Zelle, in Reihenfolge |

Alle zutreffenden Regeln werden der Reihe nach angewandt, **pro Eigenschaft gewinnt die letzte**. Eine
Regel, die nur die Textfarbe setzt, lässt den Hintergrund der vorherigen stehen. Die Reihenfolge im
Editor entscheidet also.

Die Reihenfolge ist nachträglich änderbar: Griff links im Kopf einer Regel ziehen oder die Pfeile
rechts neben dem Papierkorb benutzen. Gilt in allen Bedingungs-Editoren.

Ausblenden ist davon ausgenommen: hat eine Regel ausgeblendet, blendet keine spätere wieder ein.

## Bedingungen: Element-Ebene

Widgets mit vielen gleichartigen Kindern bieten Bedingungen zusätzlich **pro Kind** — dort ist „Zeile 3
rot" auf Widget-Ebene nicht sagbar.

| Widget | Wo | Wirkt auf |
| --- | --- | --- |
| [Statische Liste](../widgets/liste#bedingungen-je-zeile) · [Dynamische Liste](../widgets/dynamische-liste) | Dialog **Datenpunkte verwalten** → Tab **Bedingungen** (alle Zeilen) bzw. Eintrag → **Bedingungen** | Ganze Zeile · Name · Wert · Icon |
| Zweite Zeile beider Listen | Detail-Editor → **Zweite Zeile** → *Bedingungen* je Datenpunkt | dieser eine Wert |
| [Universal](../widgets/universal-widget) / Custom-Layout | Zellen-Editor → **Bedingungen** | diese eine Zelle |

Im Custom-Layout bieten alle wertführenden Zellen Bedingungen, dazu `Titel` · `Einheit` · `Text` ·
`Feld` · `Icon` · `Bild` · `Button`. Diese haben keinen eigenen Wert — eine Klausel dort liest den
Haupt-Datenpunkt des Widgets oder einen frei angegebenen.

Der Regel-Dialog ist derselbe wie auf Widget-Ebene: links **Stil wenn aktiv** (Textgröße, Textfarbe,
Hintergrund — nur bei „Ganze Zeile" —, Icon-Farbe, Fett, Kursiv) und darunter **Effekt** mit Geschwindigkeit,
rechts **Element** mit `Wirkt auf` und `Sichtbar` (`unverändert` · `anpassen` · `deaktivieren` · `ausblenden`). Text und
Icon erscheinen erst bei `anpassen`, damit hinter dem Wort „unverändert" nichts steht, das doch wirkt.

| `deaktivieren` auf … | Wirkung |
| --- | --- |
| Ganze Zeile | Zeile grau; Bedienelement, Klick auf die Zeile und Tastatur gesperrt |
| Wert | nur das Bedienelement grau und gesperrt; ein Klick auf die Zeile wirkt weiter |
| Zelle (Custom-Layout) | Zelle grau; Bedienelement und Klick-Aktion gesperrt |
| Name · Icon · Zweite Zeile | nicht verfügbar (ausgegraut) — kein Bedienelement |

Deaktivieren ist wie Ausblenden absorbierend.

Schriftschnitt und Effekt gibt es auf beiden Ebenen — nur der Umfang unterscheidet sich: Farben und
Sichtbarkeit wirken auf der Widget-Ebene auf die ganze Karte, auf der Element-Ebene auf genau ein Teil.
`Nur Rand pulsiert` bleibt der Widget-Ebene vorbehalten: ein Text oder ein Icon hat keinen Rahmen. `Drehen` und
`Wenden` sind bei `Ganze Zeile`, `Name` und `Wert` ausgegraut.

Eine Regel auf **Ganze Zeile** gibt Textfarbe, Fett/Kursiv und Icon an die Teile weiter; Hintergrund und
Ausblenden bleiben bei der Zeile. Eine Regel auf einen einzelnen Teil gewinnt gegen die Zeilen-Regel.

### Widget neu laden

Für Widgets mit fremdem Dokument (iFrame, Kamera, Bild). Aura kennt nur die Adresse, nicht den Inhalt dahinter — ändert ein Skript die Daten der eingebetteten Seite, bleibt die Anzeige ohne diese Regel stehen.

| Klausel | Wann neu geladen wird |
| --- | --- |
| mit `Hat sich geändert` | bei jedem neuen Wert des Datenpunkts |
| alle anderen Operatoren | sobald die Regel von *nicht erfüllt* auf *erfüllt* wechselt |

Wirkt auch auf Widgets in Popup-Views, ohne das Popup zu schließen. Das Widget wird komplett neu aufgebaut — Scrollposition und Eingaben im eingebetteten Inhalt gehen dabei verloren. Für rein zeitgesteuertes Neuladen stattdessen `refreshInterval` des jeweiligen Widgets verwenden.

## Marker: Sichtbarkeit

| Modus | Wirkung |
| --- | --- |
| Immer | Marker ist dauerhaft sichtbar |
| Wenn Bedingung erfüllt | Klauseln wie oben; Startklausel ist `Haupt-DP ist aktiv` |

Der Datenpunkt im oberen Bereich gehört nur zum Stil `Anzahl` (der angezeigte Wert). Sichtbarkeits-Datenpunkte stehen in den Klauseln.

## Marker: Text mit Datenpunkten

Der Text des Stils `Label` versteht dieselben [Bindings](../widgets/bindings) wie freies HTML — verfügbar bei Widget-, Bereichs- und Tab-Markern.

| Schreibweise | Beispiel | Ergebnis |
| --- | --- | --- |
| Datenpunkt | `{0_userdata.0.Pool.MaxRun} min` | `12 min` |
| Haupt-Datenpunkt des Widgets | `{dp} °C` | `21.46 °C` |
| Operations-Kette | `{0_userdata.0.Netz;round(0)} W` | `-1235 W` |
| Ausdruck | `{{ dp1 + dp2 }} W` | Summe zweier Datenpunkte |

Der Datenbank-Knopf neben dem Textfeld hängt einen gewählten Datenpunkt als `{id}` an den Text an.

| Fall | Anzeige |
| --- | --- |
| Datenpunkt ohne Wert | `–` |
| Kein Wort mit Punkt in den Klammern (`{unbekannt}`) | bleibt sichtbar stehen |
| `{dp}` bei Bereich/Tab | bleibt stehen — dort gibt es keinen Haupt-Datenpunkt |

Zahlen nutzen die global eingestellten Dezimalstellen als **Obergrenze**: `12` bleibt `12`, `21.456` wird `21.46`. Feste Breite bei Bedarf per `{id;formatValue(2)}`.

## Marker: Aggregat-Anzahl (Tab/Bereich)

Schalter in den Marker-Einstellungen eines Tabs bzw. Bereichs. Das Feld `Zählt` bestimmt, was die Zahl zusammenfasst.

| Modus | Zahl |
| --- | --- |
| Widgets mit Marker | Jedes Widget mit mindestens einem sichtbaren Marker zählt 1 |
| Nur Marker mit Bedingung | Wie oben, aber dauerhaft sichtbare Marker (z. B. reiner Freitext) zählen nicht mit |
| Summe der Zahlen | Summe der Werte aller sichtbaren Marker vom Stil `Anzahl (Datenpunkt)` |

| Fall | Verhalten |
| --- | --- |
| Marker-Option `In Aggregat-Anzahl zählen` aus | Marker wird in jedem Modus übersprungen |
| Ergebnis `0` | Aggregat-Marker wird nicht angezeigt |
| Nicht-numerischer Wert bei `Summe der Zahlen` | wird übersprungen; `true`/`false` zählen als `1`/`0` |
| Label-Marker bei `Summe der Zahlen` | zählt nicht mit, auch mit Zahl im Text |

Dezimalstellen wie bei Marker-Texten: global eingestellte Stellen als Obergrenze.
