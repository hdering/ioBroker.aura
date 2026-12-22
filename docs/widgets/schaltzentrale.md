# Schaltzentrale

Alle Zeitschaltuhren und Countdowns des Dashboards in einer Liste, egal auf welchem Tab, in welchem Popup oder in welcher Gerätekarte ihr Widget liegt, dazu freigegebene Skripte. Die Liste baut der Adapter, im Widget ist nichts einzurichten. Die Widgets Zeitschaltuhr und Countdown bleiben, wie sie sind.

| Nach Art | Nach Raum (`groupBy: room`) |
| --- | --- |
| ![](./assets/schaltzentrale/runtime.png) | ![](./assets/schaltzentrale/raum.png) |

## Bedienung

| Eintrag | Anzeige | Bedienung |
| --- | --- | --- |
| Zeitschaltuhr | ✓ letzte und → nächste Schaltung mit Wert und Grund, „Aus“ oder „Pausiert bis …“ | Schalter = Hauptschalter der Zeitschaltuhr; **⋯** = überspringen / pausieren |
| ● Ein / Aus / Wert rechts | Zustand des geschalteten Datenpunkts, ✋ = von Hand geändert | |
| Countdown | Zustand und Restzeit | Start / Pause / Weiter, **+** (5 Minuten länger), Stopp |
| Skript | läuft / gestoppt | Schalter startet bzw. stoppt das Skript |
| Ort (z. B. „Wohnen“) | Tab, Popup, Gerätekarte | antippen springt zum Tab |
| Gerätekarte / Popup | eine Zeile je Gerät | |
| **Geschützter Bereich** | liegt in einem Bereich oder Tab mit PIN | keine Bedienung, kein Name |
| ausgegraut, „Noch nicht aktiv“ | das Widget wurde noch nie angezeigt, der Adapter kennt die Zeitschaltuhr noch nicht | Widget einmal öffnen |

## Pausieren und überspringen

| Aktion | Wirkung |
| --- | --- |
| **⋯** → **Nächste Schaltung überspringen** | genau diese eine Schaltung entfällt, danach geht es normal weiter; Zeile zeigt „eine übersprungen“ |
| **⋯** → **Pausieren** (1 Stunde, 4 Stunden, bis morgen früh, 1 Woche, Zeitpunkt) | diese Zeitschaltuhr schaltet bis dahin nicht, auch keine Feiertags-/Urlaubswerte |
| **Alle pausieren** | alle Zeitschaltuhren, bis zu einem Zeitpunkt oder bis auf Weiteres; Band oben mit **Fortsetzen** |
| Pause abgelaufen | läuft von selbst weiter; Verpasstes wird nicht nachgeholt |

| ⋯ einer Zeitschaltuhr | Alle pausiert |
| --- | --- |
| ![](./assets/schaltzentrale/dialog.png) | ![](./assets/schaltzentrale/alle-pausiert.png) |

Countdowns laufen bei „Alle pausieren“ weiter. Freigegebene Skripte, die gerade laufen, werden gestoppt und am Ende der Pause wieder gestartet.

Der Schalter wirkt wie der Hauptschalter im Widget selbst: Das Zeitschaltuhr-Widget übernimmt den Zustand beim nächsten Anzeigen.

Bedienung schützen: Aktions-PIN des Widgets oder PIN von Bereich/Tab.

## Skripte

**Bearbeiten → Skripte auswählen**: Haken = in diesem Widget schaltbar; optional eigener Name. Jede Schaltzentrale zeigt nur ihre eigenen Skripte.

## Anlegen im Widget

`allowAdd` an → **+** über der Liste → **Neue Zeitschaltuhr** / **Neuer Countdown**. Editor = Einstellungen + das Widget selbst (Ereignisse dort anlegen); Stift an der Zeile = bearbeiten oder löschen. Ort „ohne Widget“, gespeichert in `aura.0.config.automations` (nicht in der Konfigurationssicherung).

## Einstellungen

| Option | Standard | |
| --- | --- | --- |
| `kinds` | alle | `timer`, `countdown`, `script` |
| `groupBy` | `kind` | `kind` = Art, `room` = Raum des geschalteten Datenpunkts, `location` = Tab/Popup, `none` = eine Liste |
| `filterMode` | `all` | Filter beim Öffnen: `all` oder `active` |
| `showFilter` | `true` | Chips „Alle“ / „Aktiv“ |
| `showKindIcon` | `true` | Symbol der Art vor jeder Zeile |
| `showTargetState` | `true` | Zustand des geschalteten Datenpunkts |
| `showLastRun` | `true` | letzte Schaltung |
| `showNextRun` | `true` | nächste Schaltung |
| `showRunReason` | `true` | Grund hinter der Schaltung („Ende Zeitraum“ …) |
| `showLocation` | `true` | Ort in der zweiten Zeile |
| `showUnpublished` | `true` | noch nicht aktive Zeitschaltuhren mitlisten |
| `allowPause` | `true` | ⋯ je Zeitschaltuhr und „Alle pausieren“ |
| `allowAdd` | `false` | **+** für Zeitschaltuhren und Countdowns ohne Widget |
| `scripts` | – | freigegebene Skripte `[{ id, name? }]` |
| `autoHeight` | `false` | Höhe folgt der Zahl der Einträge — siehe [Höhe an Inhalt anpassen](../einstellungen/editor#hohe-an-inhalt-anpassen) |

„Aktiv“ = eingeschaltete, nicht pausierte Zeitschaltuhren, laufende oder angehaltene Countdowns und laufende Skripte.

## Datenpunkte

| Datenpunkt | Inhalt |
| --- | --- |
| `aura.0.automations.registry` | alle Einträge mit Ort als JSON; schreibt der Adapter |
| `aura.0.automations.pauseAll` | `true` = alle Zeitschaltuhren pausiert |
| `aura.0.automations.pauseSnapshot` | von „Alle pausieren“ gestoppte Skripte (JSON) |
| `aura.0.config.automations` | Einträge ohne Widget (JSON) |
| `aura.0.automations.pauseUntil` | Ende der Pause (ms); Zeitpunkt in der Zukunft schreiben = pausieren bis dahin; `0` = ohne Ende |
| `aura.0.timers.<key>.pausedUntil` | Pause einer Zeitschaltuhr bis (ms); `0` = keine |
| `aura.0.timers.<key>.skipNext` | ausgelassene Schaltung `{ eventId, ts, source }` wie in `nextRun`; leer = keine |
