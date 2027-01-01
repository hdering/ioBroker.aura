# Türschloss

Zustand eines Türschlosses mit Verriegeln, Entriegeln und Öffnen (Falle ziehen). Öffnen fragt standardmäßig nach. Vorlagen für Nuki, Homematic und Matter; jedes andere Schloss über eigene Werte.

![](./assets/tuerschloss/runtime.png)

| Zustand | Rückfrage | Blockiert |
| --- | --- | --- |
| ![](./assets/tuerschloss/unlocked.png) | ![](./assets/tuerschloss/confirm.png) | ![](./assets/tuerschloss/jammed.png) |

## Datenpunkte

| Feld | Pflicht | |
| --- | --- | --- |
| `datapoint` | ja | Zustand des Schlosses (lesen) |
| `lockCommandDp` | nein | Befehls-DP für alle Aktionen; leer = `datapoint` |
| `cmdLockDp` · `cmdUnlockDp` · `cmdOpenDp` | nein | eigener DP je Aktion (z. B. Taster); leer = `lockCommandDp` |
| `movingDp` + `movingValues` | nein | „fährt gerade“ (Standard-Werte `true,1`) |
| `errorDp` + `errorValues` | nein | Fehler → „Blockiert“ (Standard-Werte `true,1`) |
| `lastActionDp` · `lastUserDp` · `lastTimeDp` | nein | Zeile „Letzte Aktion“ (Text · Wer · vor …) |
| `logDp` | nein | Protokoll (nuki-extended `logs`): Zeile „Letzte Aktion“ aus dem neuesten Eintrag, Klick öffnet die Liste |

**Gerät erkennen** füllt Vorlage und Datenpunkte aus dem Gerät des Zustands-DPs. Akku, Erreichbarkeit und Türkontakt: Abschnitt **Status-Datenpunkte** (`batteryDp`, `unreachDp`, `windowDp`). nuki-extended: Türkontakt `state.doorState` nur bei gekoppeltem Nuki-Türsensor, mit `windowOpenValues` `3`. Zahlenwerte in `lastActionDp` zeigen den Text aus `common.states`.

**Protokoll** (nuki-extended `logs`): Wer · Wie · Uhrzeit, nach Tagen gruppiert; fehlgeschlagene Versuche rot.

| trigger | source | Wie |
| --- | --- | --- |
| 0 | – | App (mit `accountUserId`), Nuki Web (Name „Nuki Web“), sonst System |
| 2 | – | Knopf am Schloss |
| 3 / 6 | – | Automatik |
| 255 | 0 / 1 / 2 | Keypad-Taste / Keypad-Code / Fingerabdruck |

## Vorlagen (`lockPreset`)

| Vorlage | Gerät | Zustand lesen | Schreiben |
| --- | --- | --- | --- |
| `typedetector` (Standard) | Matter, Alias, HM Keymatic | `false` verriegelt · `true` entriegelt | `SET`/`STATE` `false`/`true`, Öffnen: `OPEN` `true` |
| `hmip_dld` | HmIP-DLD | `LOCK_STATE` 1 / 2 | `LOCK_TARGET_LEVEL` 0 / 1 / 2 |
| `nuki_local` | nuki-local | `status.lockState` 1 / 3,6 / 5 · fährt 2,4,7 · blockiert 254 | `commands.lock` / `unlock` / `unlatch` `true` |
| `nuki_extended` | nuki-extended | `state.lockState` wie nuki-local | `_ACTION` 2 / 1 / 3 |
| `nukihub` | NukiHub (MQTT) | `lock/state` `locked` / `unlocked` / `unlatched` | `lock/action` `lock` / `unlock` / `unlatch` |
| `boolean` | einfacher Boolean | `true` verriegelt | `true` / `false`, kein Öffnen |
| `custom` | alles andere | `stateLocked` · `stateUnlocked` · `stateOpen` · `stateMoving` · `stateJammed` | `cmdLockValue` · `cmdUnlockValue` · `cmdOpenValue` |

Werte kommagetrennt. Bei einer Vorlage stehen ihre Werte ausgegraut im Editor; „Benutzerdefiniert“ übernimmt sie zum Ändern.

## Layouts

| Layout | |
| --- | --- |
| `default` | Zustand groß, Knopfleiste darunter (schmal: nur Symbole) |
| `card` (Groß) | Zustandssymbol füllt die Mitte, Zustandstext darunter, Knopfleiste unten; `iconSize` = Untergrenze |
| `compact` | eine Zeile: Umschalten + Öffnen als Symbol-Knöpfe |

| Groß | Kompakt |
| --- | --- |
| ![](./assets/tuerschloss/large.png) | ![](./assets/tuerschloss/compact.png) |

## Einstellungen

![](./assets/tuerschloss/config.png)

| Option | Standard | |
| --- | --- | --- |
| `showLabel` | `true` | Zustandstext |
| `showActions` | `true` | Knöpfe |
| `showLastAction` | `true` | Zeile „Letzte Aktion“ (nur mit DPs) |
| `allowLock` · `allowUnlock` · `allowOpen` | `true` | Aktion anbieten |
| `confirmOpen` | `true` | Rückfrage vor Öffnen |
| `confirmUnlock` · `confirmLock` | `false` | Rückfrage vor Entriegeln / Verriegeln |
| `actionHighlight` | `current` | hervorgehobene Knöpfe: `current` Knopf des aktuellen Zustands · `available` mögliche Aktionen (verriegelt → Entriegeln + Öffnen) · `none` |
| `openButtonColor` | leer | Öffnen-Knopf dauerhaft in dieser Farbe, unabhängig vom Zustand (z. B. rot als Warnung); leer = wie die anderen Knöpfe nach `actionHighlight` |

### Optik

Je Zustand (`locked` · `unlocked` · `open` · `moving` · `jammed` · `unknown`) ein eigenes Symbol und eine eigene Farbe; leer = Standard. Die Farbe gilt für Symbol, Zustandstext und den hervorgehobenen Knopf.

| Option | Standard |
| --- | --- |
| `lockedIcon` · `lockedColor` | `Lock` · grün |
| `unlockedIcon` · `unlockedColor` | `LockOpen` · gelb |
| `openIcon` · `openColor` | `DoorOpen` · Akzent |
| `movingIcon` · `movingColor` | `Loader2` (dreht sich) · Akzent |
| `jammedIcon` · `jammedColor` | `TriangleAlert` · rot |
| `unknownIcon` · `unknownColor` | `HelpCircle` · grau |

PIN nur für Öffnen: Kontextmenü › **Zugriffsschutz** › Bedienung schützen › Aktion „Öffnen (Falle ziehen)“.
