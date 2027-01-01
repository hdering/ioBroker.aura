# Zeitschaltuhr

Schreibt einen Datenpunkt zeitgesteuert. Wochentag, Uhrzeit, Astro-Ereignis (Sonnenauf-/-untergang, Dämmerung) mit Offset, einmaliges Datum oder Zeitraum. Master-Schalter pausiert ohne die Ereignisse zu verlieren.

Der **Anwender** legt im Frontend per Tipp aufs Widget Ereignisse an (nur Zeitpunkt). **Was** beim Auslösen geschrieben wird, konfiguriert der Admin im Widget-Edit-Panel.

<!-- Screenshot folgt: ./assets/zeitschaltuhr/uebersicht.png -->

## Datenpunkt

Kein Haupt-Datenpunkt am Widget. Stattdessen Widget-Optionen (Admin):

| Feld | Pflicht | Typ | |
| --- | --- | --- | --- |
| `targetDp` | ja | beliebig | Datenpunkt, der beim Auslösen geschrieben wird |
| `value` | ja | `string` | wird automatisch als `boolean` · `number` · `string` geparst |
| `holidaysDp` | nein | `string` (JSON) · `boolean` | Feiertage — Format siehe [Sondertage](#sondertage-optional) |
| `vacationDp` | nein | `string` (JSON) · `boolean` | Urlaubstage — Format siehe [Sondertage](#sondertage-optional) |
| `holidaysValue` | nein | `string` | Wert an Feiertagen — siehe [Ausnahme-Wert](#ausnahme-wert) |
| `vacationValue` | nein | `string` | Wert im Urlaub — siehe [Ausnahme-Wert](#ausnahme-wert) |

Pro Widget gibt es unter `aura.0.timers.<widget-id>` die States `config` (JSON aller Ereignisse), `enabled` (Master), `reapply` (siehe [Plan erneut anwenden](#plan-erneut-anwenden)) sowie `lastRun` und `nextRun` (siehe [Schaltanzeige](#schaltanzeige)). Der Backend-Scheduler liest aus `config`/`enabled` und schreibt `lastRun`/`nextRun`.

## Layouts

### Default
Statussymbol, Titel, Master-Schalter, Status-Zeile, Ereignisliste, Hinzufügen-Button — für mittlere Zellen.

<!-- Screenshot folgt: ./assets/zeitschaltuhr/layout-default.png -->

### Compact
Eine Kopfzeile mit Icon, Titel, Master und Zähler; darunter die Ereignisse in einer Zeile pro Eintrag — für schmale Zellen.

<!-- Screenshot folgt: ./assets/zeitschaltuhr/layout-compact.png -->

### Custom
Frei plaziert in einer Zellenmatrix. Verfügbare Komponenten: `icon`, `master`, `status`, `events`, `add`, `special-days`, `special-days-sm`, `actions` (+ Ereignis und Ausnahmetage nebeneinander). Startet auf Wunsch aus dem bisherigen Layout ([Aus Layout übernehmen](./custom-layout#aus-layout-ubernehmen)); dafür die Komponenten `status-line`, `event-list`, `master-sm`, `events-compact` und das Feld `countShort`. [Schaltanzeige](#schaltanzeige): Komponenten `target-state`, `run-line`, Felder `targetState`, `lastRun`, `nextRun`.

<!-- Screenshot folgt: ./assets/zeitschaltuhr/layout-custom.png -->

## Statusfarbe

| Farbe | Bedeutung |
| --- | --- |
| Grau | Ziel-DP nicht gesetzt (und keine [Ansage](#ansage) erlaubt) **oder** keine Ereignisse |
| Slate | Master aus — Ereignisse bleiben gespeichert |
| Orange | Master an, aber kein Ereignis aktiv |
| Grün | Mindestens ein Ereignis aktiv |

## Einstellungen (Admin)

### Sichtbare Felder

| Option | Standard | |
| --- | --- | --- |
| `showTitle` | `true` | Titel anzeigen |
| `showIcon` | `true` | Statussymbol anzeigen |
| `showMasterSwitch` | `true` | Master-Schalter anzeigen |
| `showEvents` | `true` | Ereignisliste anzeigen |
| `showAddButton` | `true` | „+ Ereignis"-Button anzeigen; bei leerer Ereignisliste immer sichtbar |
| `autoHeight` | `false` | [Höhe an Inhalt anpassen](../einstellungen/editor#hohe-an-inhalt-anpassen) — nicht im Layout Custom |
| `showTargetState` | `true` | aktueller Wert des Ziel-DPs im Kopf — siehe [Schaltanzeige](#schaltanzeige) |
| `showLastRun` | `true` | letzte Schaltung in der Statuszeile + Haken am Ereignis |
| `showNextRun` | `true` | nächste Schaltung in der Statuszeile + Pfeil am Ereignis |
| `showSpecialDaysButton` | `true` | Taste [Ausnahmetage](#ausnahmetage-im-frontend) neben „+ Ereignis“ — nur mit `holidaysDp` / `vacationDp` |
| `icon` | `Timer` | [Lucide-Icon](https://lucide.dev) |
| `iconSize` | `20` | px |
| `titleAlign` | `left` | `left` · `center` · `right` |

### Ziel-Aktion

| Option | Standard | |
| --- | --- | --- |
| `targetDp` | — | Ziel-DP — ohne Ziel-DP feuert nichts |
| `extraTargetDps` | — | Weitere Ziel-DPs („+ Weiterer Datenpunkt“), bekommen denselben Wert — z. B. mehrere Thermostate — oder eigene (`extraTargetValues`) |
| `extraTargetDelays` | — | Verzögerung je weiterem Ziel-DP in ms nach dem Auslösen (Feld „+ s“, Knopf „staffeln“) — z. B. Rollläden nacheinander anlaufen lassen; Ausschalten der Uhr verwirft offene Schaltungen |
| `offValue` | Gegenteil von `value` | **Bei Aus** des ersten DP: Wert am Ende eines Zeitraums, z. B. Thermostat `21` / `17` |
| `extraTargetValues` | — | Eigene Werte je weiterem Ziel-DP (**Bei Ein** / **Bei Aus**), z. B. Schalter `true` + Helligkeit `5` / `0`. Aus = `offValue`, `false`, `0` oder leer, auch am Ende eines Zeitraums; leeres Feld = gleicher Wert wie `targetDp` |
| `value` | `true` | **Bei Ein**: Wert beim Auslösen — genau ein Wert, `true / 5` ginge als Text an alle Ziele |
| `allowEventValue` | `false` | Anwender setzt pro Ereignis einen eigenen Wert — siehe [Wert pro Ereignis](#wert-pro-ereignis) |
| `eventValues` | — | **Werte zur Auswahl** („Werte festlegen…“): Wert · Beschriftung · Icon · Farbe; „Aus Datenpunkt übernehmen“ liest `common.states` |
| `eventValues[].extraValues` | — | Eigener Wert je weiterem Ziel-DP, Eintrag aufklappen — siehe [Mehrere Datenpunkte](#mehrere-datenpunkte) |
| `eventValueFree` | `false` | Zusätzlich freie Eingabe neben der Liste |
| `reapplyOnStart` | `false` | Beim Adapterstart den Wert schreiben, der laut Plan gerade gilt — siehe [Plan erneut anwenden](#plan-erneut-anwenden) |

Beim Auslöser-Typ **Zeitraum** schreibt der Scheduler am Ende `offValue`, ohne Vorgabe den invertierten Wert (`true → false`, `42 → 0`, sonst leerer String).

### Ansage

Ein Ereignis kann beim Auslösen etwas ansagen — z. B. täglich 7:00 „Die Mülltonne muss raus“. Über die [Sprachausgabe](../anleitungen/sprachausgabe), auch wenn kein Dashboard offen ist.

| Option | Standard | |
| --- | --- | --- |
| `allowEventAnnounce` | `false` | Feld **Ansage** im Ereignis-Editor; die Zeitschaltuhr läuft dann auch ohne `targetDp` |
| `announceTarget` | `device` | `device` = auf dem Gerät, auf dem das Ereignis gespeichert wurde · `all` = alle Geräte |
| `announceOutputs` | – | **Ausgabe an Datenpunkte**: Text zusätzlich in Datenpunkte schreiben, z. B. Alexa, SayIt, Sonos — siehe unten |
| `announceNoDevices` | `false` | Nur an die Datenpunkte, kein Aura-Gerät sagt an |

| Ansage | |
| --- | --- |
| Inhalt | Text oder Sounddatei; `[[Datenpunkt-ID]]` = Wert eines Datenpunkts |
| Zeitraum | nur am Anfang |
| mit `targetDp` | Wert schreiben **und** ansagen |
| in der Liste | 📢-Symbol am Ereignis |

#### Auf Alexa, SayIt oder Sonos

**Ausgabe an Datenpunkte** im Widget-Editor, wie in **Admin → Ansagen**: Der fertige Text wird in jeden eingetragenen Datenpunkt geschrieben (ohne ack).

**Lautsprecher suchen** listet alle gefundenen Alexa-Geräte (mit Namen aus der Alexa-App), Sonos-Lautsprecher, SayIt-Instanzen und jeden anderen beschreibbaren Datenpunkt mit Rolle `media.tts`. Antippen fügt ihn hinzu, nochmal antippen entfernt ihn. Ein freier Datenpunkt geht weiterhin über **Datenpunkt hinzufügen**.

| Ziel | Datenpunkt |
| --- | --- |
| Alexa | `alexa2.0.Echo-Devices.<Seriennummer>.Commands.speak` |
| SayIt | `sayit.0.tts.text` |
| Sonos | `sonos.0.root.<IP>.tts` — bekommt eine MP3 der Online-Stimme, siehe [Sprachausgabe](../anleitungen/sprachausgabe) |

| | |
| --- | --- |
| Lautstärke je Datenpunkt | `40` → `40;Text`; leer = nur der Text |
| Nur an die Datenpunkte | `announceNoDevices` — „Ansage auf“ wirkt dann nicht |
| Einstellbar | nur im Widget-Editor, für alle Ereignisse der Uhr gleich |

### Bedingungen

| Option | Standard | |
| --- | --- | --- |
| `allowEventConditions` | `false` | Abschnitt **Nur ausführen, wenn …** im Ereignis-Editor — Datenpunkt, Vergleich, UND/ODER, Klammern |

| Fall | Verhalten |
| --- | --- |
| Bedingung erfüllt | Ereignis schaltet |
| nicht erfüllt / Datenpunkt ohne Wert | Ereignis entfällt — „übersprungen – Bedingung nicht erfüllt“ |
| Zeitraum | geprüft am Anfang; entfällt der Anfang, entfällt auch das Ende |
| `Unverändert seit` 10 min | letzte Wertänderung des Datenpunkts ist mindestens 10 Minuten her |
| `Geändert vor max.` 10 min | letzte Wertänderung ist höchstens 10 Minuten her |
| Liste / nächste Schaltung | Filter-Symbol · „nur wenn Bedingung erfüllt“ |

**Nachholen** (im Ereignis-Editor unter der Bedingung):

| Einstellung | Verhalten |
| --- | --- |
| Nicht nachholen | Standard — entfällt |
| Für eine Dauer | wartet N Minuten (Standard 60) und schaltet, sobald die Bedingung erfüllt ist |
| Bis Uhrzeit | wartet bis zur nächsten angegebenen Uhrzeit, z. B. Sonnenuntergang → `23:00` |
| Häufigkeit | einmal je Ereignis — für „immer wieder“ siehe **Nicht zurückschalten** |
| Grenze | höchstens bis zur nächsten Schaltung der Uhr bzw. zum Ende des Zeitraums |
| Anzeige | „wartet auf Bedingung bis 23:00“ ⏳ · danach „nachgeholt“ |
| Ende | Pause, Ausschalten, Feiertags-/Urlaubswert oder Bearbeiten des Ereignisses beenden das Warten |

Beispiel „Licht aus, wenn 10 Minuten keine Bewegung war“ — Ereignis `23:00`, Wert `false`:

| | |
| --- | --- |
| WENN | Bewegungsmelder `Ist inaktiv` |
| UND | Bewegungsmelder `Unverändert seit` `10` min |
| Nachholen | Bis Uhrzeit, z. B. `06:00` |

**Während des Zeitraums der Bedingung folgen** (nur Zeitraum):

| Fall | Verhalten |
| --- | --- |
| Bedingung fällt im Zeitraum weg | Endwert wird geschrieben — „Bedingung geändert“ |
| wieder erfüllt | Startwert wird geschrieben |
| Ende des Zeitraums | schaltet nur zurück, was noch an ist |
| Plan erneut anwenden | schreibt Start- oder Endwert je nach Bedingung |
| **Nicht zurückschalten** | schaltet jedes Mal, wenn die Bedingung erfüllt wird; bei Wegfall und am Ende passiert nichts |

Beispiel „vergessenes Licht den ganzen Tag über ausschalten“ — Auslöser **Täglich** `00:00` bis `00:00`, Wert **Aus**:

| | |
| --- | --- |
| WENN | Licht `Ist aktiv` |
| UND | Bewegungsmelder `Ist inaktiv` |
| UND | Bewegungsmelder `Unverändert seit` `2` min |
| UND | Licht `Unverändert seit` `2` min |
| Während des Zeitraums der Bedingung folgen | an |
| Nicht zurückschalten | an |

### In Popup-Ansicht oder Gerätekarte

| `targetDp` | Verhalten |
| --- | --- |
| mit Platzhalter, z. B. `{{dp}}` | je Gerät ein eigener Zeitplan; Ereignisse der Vorlage gelten, bis sie für das Gerät geändert werden |
| fester Datenpunkt | ein gemeinsamer Zeitplan für alle |

Ein Gerät wird erst geplant, wenn sein Popup einmal geöffnet bzw. seine Karte angezeigt wurde. In der Vorschau des Popup-Editors wird nichts geplant.

### Sondertage (optional)

Wenn nicht gesetzt, sind die Filter „Nur Feiertage" / „Nur Urlaub" / „Ohne Sondertage" wirkungslos.

Der DP-Wert ist **entweder** ein Boolean **oder** ein JSON-Array:

| Variante | DP-Wert | Bedeutung |
| --- | --- | --- |
| **Boolean** | `true` / `false` | `true` = heute ist Sondertag, `false` = nicht |
| **JSON-Array** | `[ … ]` | Liste aus den folgenden Einträgen, beliebig gemischt |
| ↳ Tag | `"YYYY-MM-DD"` | einzelner Tag |
| ↳ Zeitraum | `"YYYY-MM-DD/YYYY-MM-DD"` | beide Enden inklusive |
| ↳ Zeitraum | `{ "from": "YYYY-MM-DD", "to": "YYYY-MM-DD" }` | beide Enden inklusive |

<details>
<summary>Beispiele</summary>

**Boolean** — z. B. `feiertage.0.heute.boolean` oder ein eigener Schalter „Urlaubsmodus“:

```json
true
```

**JSON** — Feiertage, einzeln:

```json
["2026-01-01", "2026-04-03", "2026-12-25", "2026-12-26"]
```

**JSON** — Urlaub als Zeiträume, gemischt mit einem Einzeltag:

```json
[
  "2026-05-15",
  "2026-07-20/2026-08-07",
  "2026-10-26/2026-10-30"
]
```

**JSON** — Zeitraum als Objekt (praktisch in Skripten):

```json
[{ "from": "2026-12-28", "to": "2027-01-02" }]
```

</details>

| Option | Standard | |
| --- | --- | --- |
| `holidaysDp` | — | DP für Feiertage (Boolean oder JSON-Array) |
| `vacationDp` | — | DP für Urlaub (Boolean oder JSON-Array) |
| `holidaysValue` | — | Wert, solange `holidaysDp` den Tag als Feiertag markiert |
| `vacationValue` | — | Wert, solange `vacationDp` den Tag als Urlaub markiert |
| `holidaysEditable` | `true` | Feiertagsliste im Frontend bearbeitbar |
| `vacationEditable` | `true` | Urlaubsliste im Frontend bearbeitbar |

### Ausnahmetage im Frontend

Taste unten neben „+ Ereignis“ → Popup mit je einem Reiter für Urlaub und Feiertage.

| Beschriftung | Bedeutung |
| --- | --- |
| `Urlaub heute` · `Urlaub bis 18.10.` | heute ist Sondertag — Taste hervorgehoben |
| `Urlaub ab 01.03.` · `Feiertag 24.12.` | nächster anstehender Eintrag |
| `Ausnahmetage` | nichts geplant |

Urlaub geht vor Feiertag.

| Aktion | Ergebnis im DP |
| --- | --- |
| Tag wählen, „Tag hinzufügen“ | `"YYYY-MM-DD"` |
| Tag + „Bis“, „Zeitraum hinzufügen“ | `"YYYY-MM-DD/YYYY-MM-DD"` |
| Papierkorb | Eintrag entfernt |
| „Vergangen → Alle entfernen“ | abgelaufene Einträge entfernt |

| DP-Wert | Popup |
| --- | --- |
| leer · JSON-Array | bearbeitbar; vorhandene Einträge (auch `{from,to}`) bleiben unverändert |
| Boolean (z. B. `feiertage`-Adapter) | nur Anzeige, wird nie überschrieben |
| `…Editable` = `false` | nur Anzeige |

Der DP muss existieren (Typ `string`). Die Liste gilt für jede Zeitschaltuhr mit demselben DP.

### Ausnahme-Wert

Leer = aus. Gesetzt:

| Moment | Verhalten |
| --- | --- |
| Ausnahme beginnt | Wert wird einmal in `targetDp` geschrieben (spätestens nach einem Tick) |
| Ausnahme aktiv | alle Ereignisse pausieren — außer Filter `only-vacation` (Urlaub) bzw. `only-holidays` (Feiertag) |
| Ausnahme endet | Wert des zuletzt fälligen regulären Ereignisses (bis 7 Tage zurück) wird wieder geschrieben |
| Urlaub + Feiertag | `vacationValue` hat Vorrang |

Beispiel Heizung: `vacationValue` = `16`, Urlaub als Zeitraum bis einen Tag vor der Rückkehr — am Rückreisetag läuft wieder der normale Heizplan.

## Ereignis-Editor (Anwender)

Tipp auf einen Eintrag oder den **+ Ereignis**-Button öffnet das Modal. Schließt nur über X · Abbruch · ESC (kein Klick außerhalb).

<!-- Screenshot folgt: ./assets/zeitschaltuhr/event-modal.png -->

### Auslöser

| Typ | Felder | Hinweis |
| --- | --- | --- |
| Zeit | `hour`, `minute` | tagesaktuell, kombiniert mit Wochentagen |
| Astro | `event`, `offsetMin` | `sunrise` · `sunset` · `dawn` · `dusk` · `solarNoon` mit Offset in Minuten |
| Einmalig | `iso` | feuert genau einmal, danach automatisch deaktiviert |
| Zeitraum | `fromIso`, `toIso` | feuert am Start und am Ende (`offValue` bzw. invertiert) |

### Wert pro Ereignis

Nur mit `allowEventValue`. Leer = `value`.

| Ziel-DP / Einstellung | Auswahl im Editor |
| --- | --- |
| `eventValues` gesetzt | genau diese Werte als Knöpfe; mit `eventValueFree` zusätzlich ein Eingabefeld |
| `boolean` | Ein · Aus |
| mit `common.states` | die Zustände als Knöpfe + Eingabefeld |
| `number` | Zahlenfeld mit Einheit, `min`/`max`/`step` |
| sonst | Ein · Aus + Textfeld |

Mit `eventValues` ohne `eventValueFree` schreibt der Adapter nur gelistete Werte; ein anderer Ereigniswert fällt auf `value` zurück. Die Ereignisliste zeigt Beschriftung, Icon und Farbe des Werts.

#### Mehrere Datenpunkte

Mit weiteren Ziel-DPs lässt sich jeder Eintrag unter **Werte zur Auswahl** aufklappen: ein Feld je Datenpunkt, z. B. Schalter + Helligkeit:

| Eintrag | `…STATE` | `…brightness` |
| --- | --- | --- |
| Gedimmt | `true` | `10` |
| Hell | `true` | `60` |
| Aus | `false` | leer → `0` |

| Fall | geschrieben wird |
| --- | --- |
| Feld leer | **Bei Ein** bzw. **Bei Aus** des Datenpunkts |
| Ende eines Zeitraums | immer **Bei Aus** |
| Eintrag geändert | gilt für alle Ereignisse, die ihn gewählt haben |

### Wochentage

Sieben Toggle-Chips (Mo–So) bei Zeit- und Astro-Auslösern. Kein Wochentag ausgewählt = das Ereignis feuert nie.

### Filter

| Wert | Verhalten |
| --- | --- |
| `all-days` | keine Einschränkung |
| `no-special` | überspringt Tage aus `holidaysDp` oder `vacationDp` |
| `only-holidays` | nur an Tagen aus `holidaysDp` |
| `only-vacation` | nur an Tagen aus `vacationDp` |
| `blocked` | überspringt, wenn `blockFromMin ≤ aktuelle Minute < blockToMin` (Fenster darf Mitternacht überschreiten) |

## Scheduler

Der Backend-Scheduler läuft im `iobroker.aura`-Adapter-Prozess. Tick-Intervall ist in den Instanz-Einstellungen einstellbar (`timerTickSeconds`, 5–600 s, Standard 30 s). Jeder Tick prüft alle Ereignisse aller Timer-Widgets gegen das aktuelle Tick-Fenster und schreibt fällige Werte mit `ack=false`.

Uhrzeiten rechnet der Scheduler in der Zeitzone aus den Instanz-Einstellungen (`timeZone`, z. B. `Europe/Berlin`; leer = Zeitzone des Servers, in Docker oft UTC). Die aktive Zeitzone steht in `aura.0.info.timeZone`. Weicht sie von der des Geräts ab, zeigt der Ereignis-Dialog einen Hinweis mit Knopf zum Übernehmen (die Instanz startet neu).

Logzeilen im Adapter:

```
[timers] loaded N timer widget(s)
[timers] scheduler tick = 30s
[timers] fired <Label>: <Ziel-DP> ← <Wert>
```

### Plan erneut anwenden

`aura.0.timers.<widget-id>.reapply` = `true` (z. B. per Skript) schreibt sofort den Wert, der laut Plan gerade gilt — nützlich nach Stromausfall oder Handbedienung.

| Situation | geschrieben wird |
| --- | --- |
| Ausnahme aktiv | `holidaysValue` / `vacationValue` |
| sonst | Wert des zuletzt fälligen Ereignisses (bis 7 Tage zurück); Zeitraum-Ende = `offValue` bzw. invertierter Wert |
| Timer aus (Master) | nichts |
| kein fälliges Ereignis | nichts |

Einmal-Ereignisse zählen nicht mit. Mit `reapplyOnStart` passiert dasselbe bei jedem Adapterstart.

## Schaltanzeige

![Schaltanzeige](./assets/zeitschaltuhr/switch-display.png)

| Element | zeigt |
| --- | --- |
| Punkt + Wert im Kopf | aktueller Wert des Ziel-DPs: `Ein`/`Aus`, Zahl mit Einheit, Text aus `common.states`; mehrere Ziele: `2/3 ein` |
| ✋ neben dem Wert | Ziel-DP wurde nach der letzten Schaltung von Hand geändert |
| ✓ in der Statuszeile | letzte Schaltung des Adapters (Zeit → Wert, ggf. Urlaub/Feiertag/neu angewendet) |
| → in der Statuszeile | nächste geplante Schaltung — inkl. Astro, Filter, Urlaub/Feiertage; leer bei Master aus |
| ✓ / → am Ereignis | dieses Ereignis hat zuletzt geschaltet / schaltet als Nächstes |

Solange der Adapter noch nichts gemeldet hat, zeigt die Statuszeile wie bisher die Anzahl aktiver Ereignisse (auch im Tooltip).

| State | Inhalt |
| --- | --- |
| `timers.<widget-id>.lastRun` | JSON `{ ts, eventId, label, value, source }` der letzten Schreibaktion |
| `timers.<widget-id>.nextRun` | dasselbe für die nächste geplante, `''` wenn keine ansteht |

`source`: `event` · `range-end` · `exception` · `restore` (Ausnahme vorbei) · `reapply`.

### Eingeklappt

![Eingeklappte Zeitschaltuhren](./assets/zeitschaltuhr/collapsed-status.png)

| Element | zeigt |
| --- | --- |
| 🕒 + Zeit → Wert | nächste Schaltung |
| ⏸ Pausiert | Master-Schalter aus |
| Chip | Zustand des Ziel-DPs, ✋ bei Handänderung |

Zwei normale [Kopfzeilen](../einstellungen/editor.md#kopfzeile)-Einträge mit „nur eingeklappt“ — verschieben, umfärben, löschen wie jeder andere Eintrag.

| Woher | |
| --- | --- |
| neue Zeitschaltuhr | beim Anlegen |
| bestehende, eingeklappte Zeitschaltuhr | einmalig beim Update; gelöschte Einträge kommen nicht wieder |
| Kopfzeile → **Schaltstatus einfügen** | jederzeit, solange keine Zeitschaltuhr-Werte drin sind |

Weitere Werte: Quelle „Widget-Wert“ `Zeitschaltuhr: …` (Zustand, nächste/letzte Schaltung, Automatik an/aus) bzw. Text mit `{timerTarget}` `{timerNext}` `{timerLast}` `{timerEnabled}`.

## Bearbeitungsmodus

Im Admin-Editor ist das Widget read-only — Master, Events und der „+ Ereignis"-Button reagieren nicht, der Admin stylt und layoutet nur. Ereignisse pflegt ausschließlich der Anwender im Live-Frontend.
