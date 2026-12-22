# Widgets

Übersicht aller verfügbaren Widgets. Jede Seite zeigt das Widget und seinen Einstellungs-Dialog.

## Steuerung & Anzeige

| Widget | Beschreibung |
| --- | --- |
| [Ansagen](./ansagen) | Sprachansagen für dieses Gerät im Dashboard anlegen – Auslöser, Text, Zeitfenster, Sperre; läuft im Adapter. |
| [Auswahlfeld](./auswahlfeld) | DP-Werte (0,1,2…) auf Text-Labels mappen; Dropdown schreibt den Wert zurück. |
| [Binärsensor](./binaersensor) | Allgemeinen Binärsensor anzeigen (z. B. Bewegungsmelder, Alarm). |
| [Countdown](./countdown) | Restzeit hh:mm:ss mit Start/Pause/Stopp und ±-Tasten – läuft im Adapter, schaltet am Ende einen Datenpunkt; zeigt wahlweise die Restzeit eines fremden Datenpunkts. |
| [Datumswähler](./datumswaehler) | Datum/Uhrzeit auswählen und als Datenpunkt speichern. |
| [Diagramm (einfach)](./diagramm) | Verlauf eines einzelnen Datenpunkts als einfaches Diagramm. |
| [Diagramm (erweitert)](./diagramm-erweitert) | Erweitertes Diagramm mit mehreren Datenpunkten und Optionen. |
| [Diagramm (Verteilung)](./verteilung) | Anteilige Darstellung (Balken, Torte oder Donut) beliebig vieler Gruppen aus mehreren Datenpunkten mit History-Aggregation – z.B. Energiebilanz, Kosten, Speicherbelegung |
| [Dimmer](./dimmer) | Licht dimmen – Helligkeitsregler 0–100 % mit Ein/Aus-Taste. |
| [Drehregler](./drehregler) | Wert über Drehknopf einstellen – 3 Zeigertypen, Winkelbereich konfigurierbar. |
| [Dynamische Liste](./dynamische-liste) | Datenpunkte automatisch aus einem ioBroker-Ordner auflisten. |
| [eCharts](./echarts) | Vorkonfiguriertes eCharts-Diagramm per JSON-Preset. |
| [Eingabefeld](./eingabefeld) | Text per Tastatur eingeben und in einen Datenpunkt schreiben. |
| [Fenster-/Türkontakt](./fensterkontakt) | Fenster- oder Türkontakt-Status anzeigen (offen/geschlossen). |
| [Füllstandsanzeige](./fuellstandsanzeige) | Füllstand (z. B. Wassertank, Heizöl) als Balken visualisieren. |
| [Gauge](./gauge) | Zahlenwert als Tachonadel/Kreisbogen visualisieren. |
| [HTTP-Aktion](./http-aktion) | HTTP GET/POST-Anfrage per Klick auslösen (z. B. Webhook). |
| [Mediaplayer](./mediaplayer) | Mediaplayer steuern (Sonos, Squeezeserver, Spotify …). |
| [Raumklima](./raumklima) | Temperatur, Luftfeuchtigkeit und optionalen Temperaturverlauf kombiniert anzeigen. |
| [RGB-Licht](./rgb-licht) | RGB / CCT / Dimmer in einem Widget – Helligkeit, Farbe, Lichtwärme, Effekte. |
| [Rollladen](./rollladen) | Rollladen-Position (0–100 %) steuern und anzeigen. |
| [Schalter](./schalter) | Ein/Aus-Schalter für Boolean-Datenpunkte (z. B. Lampe, Steckdose). |
| [Schieberegler](./schieberegler) | Beliebigen Zahlenwert per Schieberegler einstellen. |
| [Schnellzugriff-Chips](./chips) | Kompakte Schaltflächen-Leiste für Szenen und häufige Aktionen. |
| [Statische Liste](./liste) | Manuell gepflegte Liste mit frei konfigurierbaren Datenpunkt-Links. |
| [Szenen](./szenen) | Szenen des ioBroker-Szenen-Adapters auslösen – und in Aura anlegen: Geräte wählen, Werte festlegen. |
| [Thermostat](./thermostat) | Soll-Temperatur einstellen und Ist-Temperatur anzeigen. |
| [Türschloss](./tuerschloss) | Türschloss: Zustand, Verriegeln / Entriegeln / Öffnen mit Rückfrage (Nuki, Homematic, Matter …). |
| [Universal-Widget](./universal-widget) | Freies Raster – Zellen einzeln mit Schaltern, Reglern, Werten und Bildern belegen. |
| [Verlaufstabelle](./verlaufstabelle) | Aufgezeichnete Werte eines Datenpunkts aus dem History-Adapter als Tabelle – die letzten N Werte oder ein Zeitraum. |
| [Wert-Anzeige](./wert-anzeige) | Einen Datenpunktwert als Zahl/Text anzeigen (read-only). |

## Spezial

| Widget | Beschreibung |
| --- | --- |
| [Adapter-Logs](./adapter-logs) | Live-Log-Stream aller Adapter — Filter nach Schweregrad, Adapter und Freitext. |
| [Adapter-Status](./adapter-status) | Liste aller ioBroker-Instanzen mit Status, Update-Hinweisen und Aktionen. |
| [Alarmanlage](./alarmanlage) | ioBroker.alarm-Adapter steuern — Scharf/Inside/Nacht, Zonen, PIN, Tages-Log. |
| [Bild](./bild) | Statisches Bild, lokale Datei oder URL anzeigen. |
| [Diashow](./diashow) | Fotos und Videos aus einem Ordner als Diashow – nach Aufnahmedatum oder zufällig, als Kachel oder Bildschirmschoner. |
| [Energiefluss](./energyflow) | Haus in der Mitte, PV, Netz, Speicher und beliebige Verbraucher als Knoten rundherum – Seite und Reihenfolge frei wählbar, mit Tageswerten; aus evcc oder jedem anderen Adapter. |
| [evcc – Laden & Energie](./evcc) | PV-Erzeugung, Haus, Netz und Hausbatterie als Flussgrafik – aus einer evcc-Instanz, samt Ladepunkt-Steuerung. |
| [HTML](./html) | Beliebigen HTML/CSS-Code frei einbetten. |
| [iFrame](./iframe) | Externe Webseite oder lokale URL einbetten. |
| [Nachrichten (RSS)](./nachrichten) | RSS-/Atom-Feeds oder den rssfeed-Adapter anzeigen – als Liste, Karten, Laufschrift oder wechselnde Schlagzeile. |
| [JSON-Tabelle](./json-tabelle) | JSON-Array-Datenpunkt als formatierte Tabelle anzeigen. |
| [Kalender](./kalender) | Termine aus dem iCal-Adapter. |
| [Kamera](./kamera) | Kamera-Livebild einbinden (go2rtc / MJPEG-Stream). |
| [Karte](./karte) | Positionen (Auto, Kind, …) aus Datenpunkten auf einer OpenStreetMap-Karte anzeigen – optional mit Entfernung. |
| [Karussell](./karussell) | Horizontal scrollbare Chip-Liste – pro Item Datenpunkt + eigene Klick-Aktion. |
| [Meldungen](./meldungen) | Verlauf der eingegangenen Informationen, Warnungen und Fehler — Filter nach Schweregrad und Zeitraum. |
| [Müllabfuhr](./muellabfuhr) | Nächste Müllabfuhr-Termine vom Trash-Adapter anzeigen. |
| [Müllabfuhr-Zeitplan](./muellabfuhr-zeitplan) | Detaillierter Müllabfuhr-Kalender (Datenpunkt vom Trash-Adapter). |
| [Schaltzentrale](./schaltzentrale) | Alle Zeitschaltuhren und Countdowns des Dashboards an einem Ort – nächste Schaltung, ein/aus, Countdowns bedienen. |
| [Skript-Status](./skript-status) | Liste aller JavaScript-Skripte mit Status, Filter und Start-/Stopp-Aktionen. |
| [Statusübersicht](./statusuebersicht) | Zeigt von selbst, was Aufmerksamkeit braucht – schwache Batterien, offene Fenster, offline-Geräte; merkt sich Hinweise, bis sie quittiert sind. |
| [Uhrzeit](./uhrzeit) | Aktuelle Uhrzeit und Datum anzeigen (kein Datenpunkt nötig). |
| [Web-Komponente](./web-komponente) | Komponenten installierter Adapter (z. B. das Fluss-Diagramm von flow) — jede erscheint als eigenes Widget im Dialog „Neues Widget“. |
| [Wetter](./wetter) | Wetterdaten vom ioBroker-Wetter-Adapter anzeigen. |
| [Zeitschaltuhr](./zeitschaltuhr) | Zeitgesteuerte Ereignisse — Wochentag/Astro/Einmalig/Zeitraum. |
| [Zustandsbild](./zustandsbild) | Je nach Zustand (true/false) ein anderes Bild anzeigen. |

## Layout

| Widget | Beschreibung |
| --- | --- |
| [Abschnittstitel](./abschnittstitel) | Trennlinie mit Überschrift zur Gliederung des Dashboards. |
| [Button](./button) | Klick-Aktion auslösen (Datenpunkt schreiben, HTTP-Call, Szene …). |
| [Gruppe](./gruppe) | Mehrere Widgets in einem gemeinsamen Rahmen gruppieren. |
| [Gerätekarte](./geraetekarte) | Einmal aufbauen, für viele gleiche Geräte verwenden – nur der Datenpunkt ist je Karte verschieden. |
| [Menü](./menue) | Frei positionierbares Navigations-Menü – zeigt die Bereiche, die Tabs oder eine Übersicht aller Bereiche mit ihren Tabs zum direkten Umschalten. |
| [Panels](./panels) | Mehrere Widgets als swipebare Slides – Wischen, Pagination-Dots und Pfeil-Buttons. |
| [Spiegel](./spiegel) | Zeigt ein vorhandenes Widget live an einer zweiten Stelle an – kein Duplikat: Änderungen an der Quelle wirken sofort mit. |

## Konzepte

- [Bindings & Berechnungen](./bindings) — Datenpunkt-Platzhalter im HTML, mit Rechnen, Runden, Farben und Datum
- [Custom-Layout](./custom-layout) — Widgets mit freier Zellen-Matrix gestalten
- [Status-Symbole](./status-symbole) — eigene, schaltbare Symbole in der Statuszeile

## Datenpunkt-Wert im Widget-Namen

Der Name jedes Widgets löst `[[<dp>]]` zum aktuellen Wert dieses Datenpunkts auf, gemischt mit festem Text:

| Name | zeigt |
| --- | --- |
| `Wohnzimmer [[0_userdata.0.Temp]] °C` | `Wohnzimmer 21.5 °C` |
| `[[0_userdata.0.Status]]` | den Inhalt des Datenpunkts |

Mehrere Tokens pro Name sind erlaubt, JSON-Pfade (`[[dp?battery.soc]]`) ebenfalls; Booleans erscheinen als `AN` / `AUS`. In einer [Popup-View](../einstellungen/popups#platzhalter) kombinierbar mit `{{parent}}`.
