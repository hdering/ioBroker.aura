# Sprachausgabe

Das Dashboard spricht Texte und spielt Töne auf dem Gerät ab, auf dem es geöffnet ist — ohne zusätzlichen Adapter. Mehrere Ansagen laufen nacheinander.

## Datenpunkte

| Datenpunkt | |
| --- | --- |
| `aura.0.speech.say` | Alle Geräte |
| `aura.0.clients.<ID>.speech.say` | Nur dieses Gerät |

Der Datenpunkt leert sich nach der Übernahme von selbst.

| Regel | |
| --- | --- |
| Schon beim Laden vorhanden | wird nicht abgespielt |
| Mehrere Tabs im selben Browser | ein Gerät — nur ein Tab spielt, der sichtbare zuerst |
| Älter als 10 Minuten | verfällt (`skipped`), z. B. in einem Tab, den der Browser schlafen gelegt hat |

| Inhalt | |
| --- | --- |
| `Guten Morgen` | Text, gesprochen von der Stimme des Browsers (ohne eigene Stimme: [Online-Stimme](#online-stimme)) |
| `/sayit.0/tts.mp3`, `0_userdata.0/gong.mp3`, `https://…/gong.mp3` | Datei abspielen (`.mp3` · `.wav` · `.ogg` …) |
| `80;Es hat geklingelt` | Lautstärke;Text wie bei SayIt — auch `80;gong.mp3` |
| `{"text": "…", …}` | JSON, siehe unten |

```js
setState('aura.0.speech.say', 'Die Waschmaschine ist fertig');
setState('aura.0.clients.kuechentablet.speech.say', '60;/0_userdata.0/sounds/gong.mp3');
```

### JSON

| Feld | Typ | |
| --- | --- | --- |
| `text` | string | Gesprochener Text |
| `file` | string | Datei statt Text; hat Vorrang |
| `volume` | `0`–`100` | Standard: `speech.volume` des Geräts |
| `voice` | string | Name oder Teil des Namens einer Stimme, z. B. `Katja` |
| `lang` | string | Sprache, z. B. `de-DE`; Standard: Sprache des Dashboards |
| `rate` | `0.1`–`10` | Tempo, `1` = normal |
| `pitch` | `0`–`2` | Tonhöhe, `1` = normal |
| `interrupt` | boolean | Laufende Ansage abbrechen, Warteschlange leeren |
| `onlyVisible` | boolean | Nur bei eingeschaltetem Display (Seite sichtbar), sonst `skipped` |
| `target` | Objekt | `{ "clients": [...], "layout": "…", "tab": "…" }` — wie bei [Meldungen](../einstellungen/meldungen#empfänger) |

```js
setState('aura.0.speech.say', JSON.stringify({
    text: 'Es hat an der Haustür geklingelt',
    interrupt: true,
    target: { clients: ['flurtablet', 'kuechentablet'] },
}));
```

### Pro Gerät

| Datenpunkt | |
| --- | --- |
| `clients.<ID>.speech.muted` | `true` = stumm |
| `clients.<ID>.speech.volume` | Standard-Lautstärke `0`–`100`, Standard `100` |
| `clients.<ID>.speech.playing` | `true`, solange eine Ansage läuft |
| `clients.<ID>.speech.lastResult` | Ergebnis der letzten Ansage |

| `lastResult` | |
| --- | --- |
| `played` | Abgespielt |
| `blocked` | Browser verlangt erst eine Berührung — die Ansage wartet |
| `muted` | Gerät stumm geschaltet |
| `skipped` | Display aus (`onlyVisible`), älter als 10 Minuten oder Warteschlange voll |
| `interrupted` | Von einer Ansage mit `interrupt` abgebrochen |
| `unsupported` | Browser ohne eigene Stimme, [Online-Stimme](#online-stimme) ausgeschaltet |
| `error` | Datei nicht ladbar, Online-Stimme nicht erreichbar (kein Internet) |

## Online-Stimme

Manche Browser haben keine eigene Stimme, z. B. **Fully Kiosk** (Android-WebView). Sounddateien spielen sie ab, Text nicht. Für solche Geräte holt der Aura-Server die Ansage als MP3 bei Google Translate und das Gerät spielt sie ab wie eine Datei.

| | |
| --- | --- |
| Einstellung | Instanz-Einstellungen → **Sprachausgabe** → **Online-Stimme für Geräte ohne eigene Stimme** (Standard: an) |
| Voraussetzung | Internet am ioBroker-Server |
| Datenschutz | Der Ansagetext geht an Google |
| Nicht wirksam | `voice`, `rate`, `pitch` |
| Ausgeschaltet | `speech.lastResult` = `unsupported` |

Geräte mit eigener Stimme (Chrome, Edge, Safari, Android-Chrome) nutzen weiterhin ihre eigene.

## Autoplay

Browser spielen Ton erst ab, nachdem jemand den Bildschirm berührt hat.

| Browser | |
| --- | --- |
| Fully Kiosk | **Web Content Settings** → Autoplay von Audio/Video erlauben |
| Chrome / Chromium | Startparameter `--autoplay-policy=no-user-gesture-required` |
| Sonst | Einmal aufs Display tippen nach dem Laden |

Wird eine Ansage blockiert, erscheint unten rechts **Ton aktivieren**. Das nächste Tippen — auf den Knopf oder irgendwo — spielt sie ab. Nach 10 Minuten verfällt sie.

## SayIt

Bestehende Skripte mit `setState('sayit.0.tts.text', …)` funktionieren ohne Änderung.

**Ab SayIt 5.5.0:**

| SayIt-Instanz | |
| --- | --- |
| Ausgabetyp | **Browser** |
| Vis-Instanzen | **Aura-Dashboards** |
| Browser-Instanz | Client-IDs mit Komma getrennt; leer oder `FFFFFFFF` = alle Geräte (siehe [Client-ID](../einstellungen/settings#client-id)) |
| Aura-Instanz | Leer = `aura.0` |

Die Lautstärke aus `80;Text` wird übernommen.

**Ältere SayIt-Version** oder Vis-Instanzen auf vis/vis-2: Aura spielt jede Ansage dieser Instanz auf allen Geräten ab. Ohne installiertes VIS meldet SayIt im Log „Cannot control browser via vis(1)“ — die Ansage kommt trotzdem.

## Meldungen vorlesen

Meldungen mit `"speak": true` liest das Gerät vor, das sie anzeigt: Titel, dann Text. Voreinstellung je Schweregrad: **Admin → Meldungen → Standardwerte → Vorlesen**. Siehe [Meldungen](../einstellungen/meldungen#verhalten).

## Ansagen ohne Skript

**Admin → Ansagen**: Datenpunkt + Bedingung → Text → Geräte. Der Adapter prüft die Regeln, auch wenn kein Dashboard offen ist.

| Feld | |
| --- | --- |
| Bedingungen | Wie bei den Popup-Triggern, mit UND/ODER und Klammern |
| Ansagen | **sobald die Bedingungen erfüllt werden** (Flanke) oder **bei jedem neuen Wert** — z. B. eine Klingel, die bei jedem Druck erneut `true` meldet |
| Text oder Sounddatei | Gesprochener Text oder eine Datei wie oben |
| Geräte | Leer = alle |
| Lautstärke, Stimme | Leer = Einstellung des Geräts |
| Ausgabe an Datenpunkte | Text zusätzlich in Datenpunkte schreiben, z. B. Sonos oder SayIt — siehe unten |
| Zeitfenster | Von–bis und Wochentage; `22:00`–`06:00` geht über Mitternacht |
| Sperre | **Höchstens einmal am Tag** und/oder Mindestabstand in Minuten |

| Platzhalter | |
| --- | --- |
| `{{value}}` | Wert des ersten Datenpunkts |
| `[[Datenpunkt-ID]]` | Wert eines beliebigen Datenpunkts |
| `{{name}}`, `{{parent}}`, `{{dp}}` | Teile der ID des ersten Datenpunkts, auch in `[[{{parent}}.TEMP]]` |

| Beispiel | Bedingung | Text |
| --- | --- | --- |
| Klingel | `…klingel` = wahr | `Es hat an der Haustür geklingelt` |
| Waschmaschine | `…leistung` < `5`, Gerät: Küchentablet | `Die Waschmaschine ist fertig` |
| Morgengruß | `…bewegung_flur` = wahr, 06:00–09:00, einmal am Tag | `Guten Morgen, draußen hat es [[weather.0.temp]] Grad` |

| Regel | |
| --- | --- |
| Bedingungen beim Speichern oder Adapterstart schon erfüllt | keine Ansage |
| **Jetzt testen** | Spricht die Regel sofort, ohne Bedingung und Sperre |
| Ablage | `aura.0.config.announcements`; letzte Ansage je Regel in `aura.0.speech.announcementLog` |

### Ausgabe an Lautsprecher (Sonos, SayIt …)

**Ausgabe an Datenpunkte**: Der fertige Text wird in jeden eingetragenen Datenpunkt geschrieben (ohne ack). **Lautsprecher suchen** findet Alexa, Sonos, SayIt und andere Datenpunkte mit Rolle `media.tts` zum Antippen; ein freier Datenpunkt geht weiterhin.

| Ziel | Datenpunkt |
| --- | --- |
| Sonos Küche | `sonos.0.root.192_168_1_10.tts` |
| Alexa | `alexa2.0.Echo-Devices.<Seriennummer>.Commands.speak` |
| SayIt (z. B. Gruppe „ganzes Haus“) | `sayit.0.tts.text` |

| | |
| --- | --- |
| Lautstärke je Datenpunkt | `80` → `80;Text`; leer = nur der Text |
| Nur an die Datenpunkte | Kein Aura-Gerät sagt an; Geräte-Einstellungen sind dann ausgegraut |
| Bedingungen, Zeitfenster, Sperre | gelten wie für die Geräte |
| Ansagen aus dem Dashboard-Widget | Datenpunkte nur im Admin einstellbar |

**Sonos** (`sonos.N.root.<IP>.tts`) spielt nur Audiodateien ab, keinen Text. Aura schreibt dort statt des Texts `Lautstärke;URL` einer MP3 der Online-Stimme (`<Aura>/speech/tts.mp3?text=…`, lange Texte in mehreren Teilen).

| Voraussetzung | |
| --- | --- |
| Instanz-Option „Online-Stimme“ | an (Text geht an Google) |
| Aura erreichbar | eigener Port per HTTP **oder** Web-Instanz auf demselben Host ohne HTTPS und ohne Anmeldung |
| Sounddatei als Ansage | nur als `http(s)://`-URL |
| Geht nicht | Grund im ioBroker-Log; dann SayIt mit Ausgabe „Sonos“ und `sayit.N.tts.text` eintragen |

### Im Dashboard

Das Widget [Ansagen](../widgets/ansagen) legt dieselben Regeln direkt im Dashboard an — ohne Admin.

| | |
| --- | --- |
| Geräte | nur das Gerät, auf dem die Ansage angelegt wurde (Option `allowOtherDevices` gibt alle frei) |
| Ändern | nur auf diesem Gerät |
| Admin → Ansagen | zeigt sie als „vom Gerät …“; **Übernehmen** macht sie zur Admin-Ansage |
| Speichern im Admin | überschreibt keine Ansagen, die ein Gerät inzwischen angelegt oder geändert hat |

## Ansage am Ende eines Countdowns

Im [Countdown](../widgets/countdown#ansage-am-ende): Feld **Ansage am Ende**, z. B. `{{title}} ist fertig`. Standard: auf dem Gerät, auf dem Start gedrückt wurde.

## Ansage nach Zeitplan

In der [Zeitschaltuhr](../widgets/zeitschaltuhr#ansage) mit **Ansage pro Ereignis**: Feld **Ansage** je Ereignis, z. B. täglich 7:00 „Die Mülltonne muss raus“. Standard: auf dem Gerät, auf dem das Ereignis gespeichert wurde. Mit **Ausgabe an Datenpunkte** im Widget-Editor auch auf einer Alexa, über SayIt oder Sonos — wie bei den Ansagen im Admin.
