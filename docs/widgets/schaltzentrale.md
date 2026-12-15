# Schaltzentrale

Alle Zeitschaltuhren und Countdowns des Dashboards in einer Liste, egal auf welchem Tab, in welchem Popup oder in welcher Gerätekarte ihr Widget liegt. Die Liste baut der Adapter, im Widget ist nichts einzurichten. Die Widgets Zeitschaltuhr und Countdown bleiben, wie sie sind.

| Nach Art | Nach Raum (`groupBy: room`) |
| --- | --- |
| ![](./assets/schaltzentrale/runtime.png) | ![](./assets/schaltzentrale/raum.png) |

## Bedienung

| Eintrag | Anzeige | Bedienung |
| --- | --- | --- |
| Zeitschaltuhr | nächste Schaltung oder „Aus“ | Schalter = Hauptschalter der Zeitschaltuhr |
| Countdown | Zustand und Restzeit | Start / Pause / Weiter, **+** (5 Minuten länger), Stopp |
| Ort (z. B. „Wohnen“) | Tab, Popup, Gerätekarte | antippen springt zum Tab |
| Gerätekarte / Popup | eine Zeile je Gerät | |
| **Geschützter Bereich** | liegt in einem Bereich oder Tab mit PIN | keine Bedienung, kein Name |
| ausgegraut, „Noch nicht aktiv“ | das Widget wurde noch nie angezeigt, der Adapter kennt die Zeitschaltuhr noch nicht | Widget einmal öffnen |

Der Schalter wirkt wie der Hauptschalter im Widget selbst: Das Zeitschaltuhr-Widget übernimmt den Zustand beim nächsten Anzeigen.

Bedienung schützen: Aktions-PIN des Widgets oder PIN von Bereich/Tab.

## Einstellungen

| Option | Standard | |
| --- | --- | --- |
| `kinds` | alle | `timer`, `countdown` |
| `groupBy` | `kind` | `kind` = Art, `room` = Raum des geschalteten Datenpunkts, `location` = Tab/Popup, `none` = eine Liste |
| `filterMode` | `all` | Filter beim Öffnen: `all` oder `active` |
| `showFilter` | `true` | Chips „Alle“ / „Aktiv“ |
| `showLocation` | `true` | Ort in der zweiten Zeile |
| `showUnpublished` | `true` | noch nicht aktive Zeitschaltuhren mitlisten |
| `autoHeight` | `false` | Höhe folgt der Zahl der Einträge — siehe [Höhe an Inhalt anpassen](../einstellungen/editor#hohe-an-inhalt-anpassen) |

„Aktiv“ = eingeschaltete Zeitschaltuhren und laufende oder pausierte Countdowns.

## Datenpunkt

| Datenpunkt | Inhalt |
| --- | --- |
| `aura.0.automations.registry` | alle Einträge mit Ort als JSON; schreibt der Adapter |
