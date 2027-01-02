# Mediaplayer

Steuert einen Mediaplayer (Sonos, Squeezeserver, Spotify u. a.) über getrennte Datenpunkte für Wiedergabe, Lautstärke, Titel und Cover. Mit Fortschrittsbalken, Lautstärke-Schnellwahl und frei belegbaren Schnellzugriff-Chips. Auf Mobilgeräten erscheint ein vertikaler Aufbau.

Mögliche Bildquellen (URL, Adapter-Pfad, Datei, Base64): siehe [Bildpfade](./bildpfade).

## Datenpunkt

Kein Pflicht-Datenpunkt — jede Funktion wird über einen eigenen DP angebunden. Steuer-DPs (Play/Pause/Stop/Prev/Next) werden beim Klick mit `true` gepulst, Shuffle/Repeat schalten zum nächsten Modus.

| Feld | Typ | |
| --- | --- | --- |
| `titleDp` / `artistDp` / `albumDp` | — | Track-Infos (Titel, Interpret, Album) |
| `coverDp` | `string` | Cover-Bild-URL |
| `sourceDp` | — | Quelle/Zone |
| `playStateDp` | — | Wiedergabe-Status (`true` · `1` · `play` · `playing`) |
| `playDp` / `pauseDp` | `boolean` | Wiedergabe / Pause |
| `prevDp` / `nextDp` | `boolean` | vorheriger / nächster Titel |
| `shuffleDp` / `repeatDp` | `boolean`, `number`, `string` | Zufall / Wiederholung; dürfen auf denselben DP zeigen, wenn er beides enthält (z. B. WiiM `loopmode`) |
| `modeStateDp` | `number`, `string` | gemeldeter Shuffle-/Repeat-Status, nur wenn der Adapter ihn getrennt liefert (z. B. WiiM `loop_mode`) |
| `volumeDp` | `number` | Lautstärke |
| `muteDp` | `boolean` | Stummschaltung |
| `mediaProgressDp` / `mediaLengthDp` | `number` | Fortschritt / Länge in Sekunden oder Millisekunden (Balken und Zeitanzeige) |
| `mediaProgressStrDp` / `mediaLengthStrDp` | `string` | formatierte Zeitangaben (leer: aus Fortschritt / Länge gebildet) |

## Layouts

### Default
Cover links über volle Höhe, rechts Track-Info, Fortschritt, Steuerung, Lautstärke und Schnellwahl.

### Compact
Eine Zeile mit Cover-Thumbnail, Titel/Interpret, Steuerung und kompaktem Lautstärkeregler — für Listen.

### Mobil
Auf Mobilgeräten automatisch: vertikaler Aufbau mit zentriertem Cover, Steuerzeile und Lautstärke.

### Custom
Cover, Play/Pause, Prev/Next, Shuffle/Repeat, Mute, Lautstärkeregler, Chips, Felder und Status-Badges frei in einer Zellenmatrix platzieren — siehe [Custom-Layout](./custom-layout). Startet auf Wunsch aus dem bisherigen Layout ([Aus Layout übernehmen](./custom-layout#aus-layout-ubernehmen)); dafür die Komponenten `player` (Cover, Titel, Steuerung, Lautstärke), `player-compact`, `progress` und `chips-row`.

## Einstellungen

Alle Optionen werden im Editor unter **Widget bearbeiten** gesetzt.

![](./assets/mediaplayer/config.png)

### Anzeige

Sichtbare Elemente; ein Element wird zusätzlich nur gezeigt, wenn der zugehörige DP gesetzt ist.

| Option | Standard | |
| --- | --- | --- |
| `showCover` | `true` | Cover anzeigen |
| `showSubtitle` | `true` | Interpret · Album anzeigen |
| `showSource` | `true` | Quelle anzeigen (nur mit `sourceDp`) |
| `showPrev` / `showNext` | `true` | Skip-Tasten (nur mit DP) |
| `showShuffle` / `showRepeat` | `true` | Zufall / Wiederholung (nur mit DP) |
| `showVolume` | `true` | Lautstärkeregler (nur mit `volumeDp`) |
| `showVolumePresets` | `true` | Lautstärke-Schnellwahl 25/50/75/100 % unter dem Regler |
| `showMute` | `true` | Mute-Taste (nur mit `muteDp` oder `muteViaVolume`) |
| `showTime` | `true` | Zeiten unter dem Fortschrittsbalken (Compact: `false`, solange keine Text-DPs gesetzt sind) |
| `showChips` | `true` | Schnellzugriff-Chips (nur wenn vorhanden) |
| `showIcon` | `true` | Platzhalter-Icon ohne Cover |
| `icon` | `Music` | [Lucide-Icon](https://lucide.dev) |
| `iconSize` | `20` | px |

### Tastengrößen

Durchmesser in px (16–160). Größere Tasten brauchen mehr Höhe; für Touch sind etwa 44 px angenehm.

| Option | Standard | |
| --- | --- | --- |
| `playButtonSize` | `38` | Play/Pause; leer bei gesetztem `buttonSize`: `buttonSize` + 10 |
| `buttonSize` | `28` | Zurück, Weiter, Stop, Shuffle, Repeat, Mute (mobil Zurück/Weiter/Stop `35`) |

### Lautstärke

| Option | Standard | |
| --- | --- | --- |
| `volumeMin` | `0` | DP-Minimum |
| `volumeMax` | `100` | DP-Maximum |
| `volumeStep` | `1` | Schrittweite |
| `muteViaVolume` | `false` | Stummschalten durch Lautstärke `0` (z. B. Alexa ohne echtes Mute) |

### Schnellzugriff

| Option | Standard | |
| --- | --- | --- |
| `chips` | — | Liste aus `{ id, label, icon, dp, value }`; schreibt `value` (Standard `true`) |
