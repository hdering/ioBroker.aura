# Einstellungen

Allgemeine Einstellungen: Frontend, Grid, Sicherheit und Backup.

![](./assets/einstellungen.png)

| Karte | |
| --- | --- |
| Sprache | Deutsch / Englisch |
| Editor | Automatisch speichern + Intervall (`Strg+S`, auf Apple-Geräten `⌘+S`, speichert sofort) |
| Rückgängig / Wiederholen | `Strg+Z` / `Strg+Y` (Apple: `⌘+Z` / `⌘+Y`) oder die Pfeile in der Speicherleiste; jeder Schritt einzeln, auch nach dem Speichern und nach einem Neuladen der Seite (solange niemand anderes die Konfiguration inzwischen geändert hat; Wiederholen geht beim Neuladen verloren). **Verwerfen** setzt alles Ungespeicherte zurück und ist selbst rückgängig. In Textfeldern gilt das Rückgängig des Browsers |
| Ungespeichert nach Neuladen | Ungespeicherte Änderungen bleiben nach `F5` erhalten **und ungespeichert**; die Speicherleiste zeigt „Ungespeicherte Änderungen · aus der letzten Sitzung übernommen“. Speichern, Verwerfen oder Rückgängig ist Handarbeit (bis 0.60.8 wurden sie beim Laden des Admins automatisch gespeichert) |
| Frontend im selben Browser | Das Frontend zeigt immer den gespeicherten Stand. Läuft es im selben Browser wie ein Admin, übernimmt es dessen ungespeicherte Änderungen nicht mehr live (bis 0.60.8 wanderte jedes Verschieben sofort ins Frontend-Tab) und lässt Kopie und Markierung des Admins unangetastet; nach **Speichern** kommt der neue Stand wie auf jedem anderen Gerät über die Verbindung zum Adapter |
| Verlauf (Uhr-Symbol in der Speicherleiste) | Alle Schritte dieser Sitzung mit Beschreibung („Widget „Küche“ verschoben“), Klick springt zu einem Stand. Darunter die gespeicherten Stände (Auto-Backups): Wiederherstellen legt vorher eine Sicherung des aktuellen Stands ab und ist ein einzelner Rückgängig-Schritt |
| Admin-PIN | Passwort für den Adminbereich (min. 4 Zeichen). Wird serverseitig im Adapter geprüft (scrypt); nach dem Update auf diese Version einmalig neu setzen. Die Anmeldung gilt 8 Stunden — danach führt der Editor zurück zur Anmeldung. PIN vergessen: siehe [Admin-PIN zurücksetzen](#admin-pin-zurucksetzen) |
| Super-Admin-Schlüssel | Schützt Standard-Views vor Löschen; aktiviert über `/admin/popups?key=…` |
| Admin-Basis-URL | Relative Bildpfade in JSON-Tabellen-Widgets auflösen |
| Verbundene Geräte | Liste der Clients; umbenennen, feste ID vergeben, entfernen |
| Backup & Restore | Manuelles Backup laden/importieren (enthält die [eigenen Icons](./editor#eigene-icons)); Auto-Backups (Anzahl, Wiederherstellen). Jeder Eintrag nennt neben Datum und Uhrzeit die Aura-Version, die ihn geschrieben hat, und trägt sie auch im Dateinamen (`backup-2026-09-21T14-34-07-891Z-v0.66.0.json.gz`). Schreibt ein Skript oder ein anderes Werkzeug einen `aura.0.config.*`-Datenpunkt ohne `ack`, sichert der Adapter den vorherigen Stand automatisch in dieselbe Liste („Fremder Schreibzugriff von …“, höchstens alle 30 s je Datenpunkt) |
| ioBroker-Backup (BackItUp) | Das normale ioBroker-Backup enthält alles: Dashboards und Einstellungen, eigene Icons, Auto-Backups und den Datenordner `iobroker-data/aura.0` (PINs als Hash, Inhalte geschützter Bereiche). Den Datenordner erst ab der Version nach 1.27.4 — danach ein neues Backup anlegen. Windows-Host: js-controller lässt den Datenordner aus, dort von Hand kopieren |
| Alles zurücksetzen | Löscht Dashboards, Widgets, Themes und Einstellungen — nicht rückgängig |

## Admin-PIN zurücksetzen

Der PIN liegt nur als Hash im Adapter und lässt sich nicht anzeigen.

| Schritt | ioBroker-Admin → Instanzen → Aura (Schraubenschlüssel) |
| --- | --- |
| 1. Haken setzen | Abschnitt **Sicherheit** → **Admin-PIN beim nächsten Start zurücksetzen** |
| 2. Speichern | **Speichern und schließen** — die Instanz startet neu |
| 3. Adminbereich öffnen | Aura fragt wie bei der Ersteinrichtung nach einem neuen PIN |

| Hinweis | |
| --- | --- |
| Bleibt erhalten | PINs geschützter Bereiche und Tabs, alle Dashboards und Einstellungen |
| Abgemeldet | Alle offenen Admin- und Bereichs-Sitzungen, auf allen Geräten |
| Haken | Entfernt sich nach dem Zurücksetzen selbst; die Instanz startet dafür ein zweites Mal |
| Log | `aura: admin PIN reset from the instance settings …` (Warnung) |
| Kein Datenpunkt | Absicht: Datenpunkte kann jeder Socket-Client schreiben, auch das Frontend |

### Manuell (SSH)

Ohne Zugriff auf den ioBroker-Admin geht es direkt auf dem ioBroker-Host:

| Schritt | Befehl |
| --- | --- |
| 1. Instanz stoppen | `iobroker stop aura.0` |
| 2. In das Datenverzeichnis wechseln | `cd /opt/iobroker/iobroker-data/aura.0` |
| 3. Sicherung anlegen | `cp security.json security.json.bak` |
| 4. Admin-PIN löschen | siehe unten |
| 5. Instanz starten | `iobroker start aura.0` |
| 6. Adminbereich öffnen | Aura fragt wie bei der Ersteinrichtung nach einem neuen PIN |

Schritt 4:

```bash
node -e 'const f="security.json",fs=require("fs");const d=JSON.parse(fs.readFileSync(f,"utf8"));d.admin=null;d.serverSecret=null;fs.writeFileSync(f,JSON.stringify(d),{mode:0o600})'
```

| Hinweis | |
| --- | --- |
| Andere Instanz | `aura.0` in Schritt 1, 2 und 5 durch die eigene Instanz ersetzen (z. B. `aura.1`) |
| Docker / andere Installation | Datenverzeichnis ist `<ioBroker-Verzeichnis>/iobroker-data/aura.<n>/`; die Befehle im Container ausführen |
| Ohne `node` | `security.json` im Editor öffnen, `"admin":{…}` durch `"admin":null` und `"serverSecret":"…"` durch `"serverSecret":null` ersetzen (meldet alle ab) |
| Rückgängig | `security.json.bak` zurück nach `security.json` kopieren, Instanz neu starten |

## Web-Instanz (/aura/) {#web-adapter-erweiterung-visu-app}

Aura läuft über eine Web-Instanz als `<web-port>/aura/` – auch für die ioBroker Visu App und den Cloud-Adapter. Umzug von Port 8095: [Umzug auf den Web-Adapter](../anleitungen/umzug-web-adapter).

| Schritt | ioBroker-Admin → Instanzen → Aura (Schraubenschlüssel) |
| --- | --- |
| 1. Web-Instanz wählen | Ganz oben **Web-Adapter (/aura/)** → **Web-Instanz (/aura/)** |
| 2. Speichern | Aura und die gewählte Web-Instanz starten neu |
| 3. Aufrufen | `http://<iobroker-ip>:<web-port>/aura/` – Adminbereich unter `…/aura/#/admin` |

| Hinweis | |
| --- | --- |
| Liste leer | Füllt sich erst, wenn die Aura-Instanz läuft |
| Eine Web-Instanz je Aura-Instanz | Eine schon belegte Web-Instanz ist in der Liste markiert, darunter steht ein gelber Hinweis (rot, wenn sie trotzdem gewählt ist) |
| Visu App einrichten | **QR-Code für die ioBroker Visu App anzeigen** und in der App unter Einstellungen → **Lokal** scannen: Adresse und Aura als Anwendung sind dann eingestellt (ab App 3.3.3 unter Android, 2.5.2 unter iOS). Mit einer bei ioBroker.pro angemeldeten `cloud`-Instanz enthält der Code auch das Konto mit Passwort, also niemandem zeigen |
| Visu App / ioBroker.pro | Dieselbe Web-Instanz wählen, die im Cloud-Adapter (`cloud.0`) eingetragen ist – meist `web.0`. Der Cloud-Adapter leitet nur **eine** Web-Instanz weiter; Aura, vis und andere Apps müssen alle über sie laufen |
| Eigene Web-Instanz | Z. B. `web.1` nur für Aura: geht lokal, aber nicht über die Cloud. `cloud.0` auf `web.1` umstellen macht Aura erreichbar, vis dann nicht mehr ([#688](https://github.com/hdering/ioBroker.aura/issues/688)) |
| Neustarts | Die gewählte Web-Instanz startet bei jedem Start, Stopp und Speichern der Aura-Instanz neu (technisch bedingt) – andere Web-Instanzen nicht |
| Socket | Die Web-Instanz braucht ihren integrierten Socket (Standard) – darüber laufen die Live-Werte |
| HTTPS, Zertifikat | Kommen von der Web-Instanz |
| Anmeldung | Ist in der Web-Instanz die Anmeldung aktiv, gilt sie zusätzlich zu den Aura-PINs. Ausnahme: der [MCP-Endpunkt](mcp#web-instanz) `/aura/mcp` prüft nur seinen Token (Web-Adapter neuer als 9.2.0) |
| Aura gestoppt | `/aura/` zeigt „Aura ist hier nicht erreichbar“ und lädt von selbst neu, sobald Aura wieder läuft; die Web-Instanz läuft weiter |
| Multihost | Die Web-Instanz muss auf demselben Host laufen wie Aura (lokaler Socket). Auf einem anderen Host öffnet Aura seinen eigenen Port |
| Fremde Seiten | Über Auras Proxy eingebettete Seiten (iFrame mit Proxy, Feed-Artikel) laufen abgeschottet in einem eigenen Ursprung und sehen weder die Cookies noch den Speicher des Web-Adapters |

### Eigener Port (veraltet) {#nur-uber-die-web-instanz}

Abschnitt **Aura-Server**. Nur noch für Adressen, die auf `:8095` zeigen.

| Einstellung | |
| --- | --- |
| Eigener Port (veraltet) | Nur sichtbar, solange er an ist. Abschalten fragt nach und ist endgültig – die Option verschwindet danach |
| Alten Port weiterleiten (Übergang) | Port aus: `:8095` leitet nur noch auf `/aura/` weiter und nimmt die Geräte-Einstellungen mit ([Details](../anleitungen/umzug-web-adapter#alten-port-weiterleiten)) |
| Port, Erreichbar über, HTTPS, Socket-Backend | Nur sichtbar, solange Aura einen eigenen Port öffnet |
| Erreichbar über → Nur über die Web-Instanz | Port an, aber nur auf `127.0.0.1` – im Netzwerk zu, Aura nur als `<web-port>/aura/` |

| Ohne eigenen Port | |
| --- | --- |
| Neuinstallation | Startet ohne eigenen Port, wenn auf dem Host eine Web-Instanz läuft (wird automatisch gewählt) |
| Rückfall | Keine Web-Instanz gewählt, sie fehlt oder läuft auf einem anderen Host: Aura öffnet den Port trotzdem, Grund im Log, Hinweis in der Instanz-Konfiguration |
| Instanz-Links | „Aura Frontend“ und „Aura Backend“ zeigen auf `<web-port>/aura/` |
| KI-Zugriff (MCP) | Der Konfigurationsblock nennt `<web-port>/aura/mcp` ([MCP](mcp#web-instanz)) |
| Backend prüfen | „Aura has no port of its own — it is reached through web.0“ |
| js-controller 8 | Mit eigenem Port: meldet Port und Adresse als belegte Ressource des Hosts (`system.host.<host>.usedResources.tcpPort`); hält eine andere Instanz den Port, nennt Aura sie im Log |

## Client-ID

Jedes Gerät bekommt eine ID; darüber wird es einzeln angesprochen:
`aura.0.clients.<ID>.navigate.url`, `.navigate.target`, `.popup.open`, `.popup.close`, `.messages.send`,
`.idleReturn.snoozeMinutes`, `.idleReturn.delay`, `.idle.active`, `.idle.enabled`, `.idle.delay`,
`.speech.say`, `.speech.muted`, `.speech.volume` ([Sprachausgabe](../anleitungen/sprachausgabe)).

Die ID wird beim ersten Kontakt vergeben und dann im Browser gespeichert (Web-Speicher
und zusätzlich ein Cookie `aura-device`). Sie bleibt danach unverändert — Browser-Updates,
Auflösungs- oder Skalierungswechsel ändern sie nicht, ebenso wenig ein gelöschter
Web-Speicher (Fully: *Delete Web Storage*), solange das Cookie bleibt.

Baugleiche Geräte (z. B. zwei Fire-Tablets mit Fully) bekommen beim ersten Kontakt
dieselbe Start-ID. Das zweite Gerät erkennt das am fremden `info.deviceToken` und meldet
sich innerhalb einer Minute unter einer neuen ID an. Feste IDs (`?client=`, ✎) sind
davon ausgenommen.

::: warning Web-Speicher UND Cookies gelöscht
Dann kann Aura baugleiche Geräte nicht mehr auseinanderhalten und vergibt eine neue ID.
Für Kiosk-Tablets, die beides löschen, die ID fest in die Start-URL schreiben (`?client=`).
:::

| Feste ID vergeben | |
| --- | --- |
| Einstellungen → Verbundene Geräte | Beim eigenen Gerät auf ✎, Feld **Feste ID für dieses Gerät** |
| Beim Aufruf | `http://<host>:<web-port>/aura/?client=wohnzimmer-tablet` |
| Beim Aufruf eines Tabs | `http://<host>:<web-port>/aura/?client=wohnzimmer-tablet#/view/<layout>` – hinter dem `#` angehängt gilt der Parameter auch, Aura setzt ihn vor das `#` |
| Erlaubt | `a–z`, `0–9`, `-`, `_`, max. 40 Zeichen; `register`, `resolution`, `deleteRequest` sind belegt |

| | ✎ (Feste ID) | `?client=` |
| --- | --- | --- |
| Gespeichert im Browser | ja | nein — gilt nur, solange der Parameter in der URL steht |
| Ohne Parameter geöffnet | feste ID | eigene ID des Geräts |
| Bisheriger Eintrag | wird entfernt, wenn er diesem Browser gehört | bleibt |

Skripte, die noch die alte ID verwenden, laufen danach ins Leere.

::: tip
Wird der Browser eines Geräts gewechselt (Chrome → Edge), meldet sich das Gerät als
neuer Client. Mit einer festen ID über `?client=` bekommen beide dieselbe ID.
:::

## Gerät entfernen

| Weg | |
| --- | --- |
| Einstellungen → Verbundene Geräte | Beim Gerät auf 🗑, bestätigen |
| Datenpunkt | Client-ID in `aura.0.clients.deleteRequest` schreiben |
| Blockly / Skript | `setState('aura.0.clients.deleteRequest', '129841a3ce70e541')` |

Der Adapter löscht `aura.0.clients.<ID>` samt allen Unterpunkten und leert den
Datenpunkt wieder. Geschrieben wird nur die ID — nicht der ganze Pfad. Das
Bestätigt-Flag (`ack`) spielt keine Rolle. Ergebnis steht im Instanz-Log
(`[clients] deleted: …`).

Ist das Gerät noch offen, meldet es sich beim nächsten Kontakt sofort neu an —
erst Browser/Kiosk schließen, dann löschen.

| Relais-Datenpunkte unter `aura.0.clients.` | |
| --- | --- |
| `register` | JSON `{clientId, name}` — legt einen Client an |
| `resolution` | JSON `{clientId, width, height, deviceToken}` — Auflösung melden |
| `deleteRequest` | Client-ID — löscht diesen Client |

Alle drei leeren sich nach der Ausführung selbst.

## Rückkehr steuern

Die [automatische Rückkehr zum Standard-Tab](./layouts#navigation) lässt sich zur Laufzeit
aussetzen oder umstellen — für ein Gerät oder für alle.

| Datenpunkt | |
| --- | --- |
| `aura.0.clients.<ID>.idleReturn.snoozeMinutes` | Minuten pausieren; zählt selbst auf 0 herunter |
| `aura.0.clients.<ID>.idleReturn.delay` | Verzögerung für dieses Gerät: `-1` = Einstellung des Dashboards, `0` = aus, sonst Sekunden |
| `aura.0.idleReturn.snoozeMinutes` | Dasselbe für alle Geräte |
| `aura.0.idleReturn.delay` | Dasselbe für alle Geräte |

```js
// 30 Minuten am Wandtablet stehenbleiben
setState('aura.0.clients.wohnzimmer-tablet.idleReturn.snoozeMinutes', 30);
// sofort wieder aktivieren
setState('aura.0.clients.wohnzimmer-tablet.idleReturn.snoozeMinutes', 0);
```

Die Pause läuft immer ab — der Adapter zählt sie minütlich herunter, auch über einen
Neustart hinweg. `delay` gilt dagegen dauerhaft und überstimmt die Dashboard-Einstellung
in beide Richtungen: ein Wert über 0 schaltet die Rückkehr auch dort ein, wo sie im
Dashboard aus ist.

Dasselbe ohne Skript: das Element **Rückkehr-Pause** in Header, Tab-Leiste oder
Bereichs-Menü, oder ein Schalter-Widget auf einen der Datenpunkte.

## Leerlauf

| Datenpunkt | |
| --- | --- |
| `aura.0.clients.<ID>.idle.active` | `true`, sobald das Gerät die eingestellte Zeit ohne Eingabe war; bei der nächsten Eingabe `false` |
| `aura.0.clients.<ID>.idle.delay` | Leerlauf-Zeit für dieses Gerät: `-1` = Einstellung des Dashboards, `0` = aus, sonst Sekunden |
| `aura.0.clients.<ID>.idle.enabled` | `true`, wenn die Leerlauf-Erkennung auf diesem Gerät an ist (schreibt das Gerät) |
| `aura.0.idle.allIdle` | `true`, wenn kein Gerät benutzt wird — über alle eingeschalteten Geräte mit Leerlauf-Erkennung |
| `aura.0.idle.inUse` | Anzahl der gerade benutzten Geräte |

Ein Gerät gilt als ausgeschaltet, wenn es sich 3 Minuten nicht gemeldet hat (`info.lastSeen`); es zählt dann nicht mit.

Die Zeit stellt **Frontend-Design → Navigation → Leerlauf des Geräts melden** ein (global, pro Layout oder Bereich).
Anwendung: [Bildschirmschoner](./popups#bildschirmschoner), Display dimmen per Skript.
