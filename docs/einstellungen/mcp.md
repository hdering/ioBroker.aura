# KI-Zugriff (MCP)

Aura stellt unter `POST /mcp` einen MCP-Server bereit. Ein KI-Assistent (Claude Desktop, Claude Code, …) liest damit die Dashboard-Struktur, schlägt Widget-Optionen nach und baut Tabs — ohne dass jemand JSON von Hand schreibt.

::: warning
Der Assistent verändert dein Dashboard. Widgets können an der falschen Stelle landen, Optionen ohne Wirkung bleiben, ein Tab überschrieben werden. Vor jedem Schreibvorgang sichert Aura nach `aura.0.backups` — das Ergebnis trotzdem ansehen. Nicht auf einem System aktivieren, dessen Störung du dir nicht leisten kannst.
:::

## Voraussetzungen

|                               |                                                                             |
| ----------------------------- | --------------------------------------------------------------------------- |
| Aura-Instanz                  | läuft; Endpunkt unter der Web-Instanz als [`<web-port>/aura/mcp`](#web-instanz) |
| [ioBroker-MCP](#iobroker-mcp) | **Pflicht.** Nur er kennt die Datenpunkte                                   |
| KI-Client                     | mit MCP über HTTP (Claude Desktop, Claude Code, …)                          |

Beide MCP-Server müssen auf **dieselbe** ioBroker-Installation zeigen.

## Arbeitsteilung

| Frage                                       | ioBroker-MCP | Aura-MCP |
| ------------------------------------------- | ------------ | -------- |
| Welche Datenpunkte, Räume, Gewerke gibt es? | ✅           | —        |
| Welche Widget-Typen, welche Optionen?       | —            | ✅       |
| Wie sieht das Dashboard heute aus?          | —            | ✅       |
| Ist dieses Widget-JSON gültig?              | —            | ✅       |
| Dashboard ändern                            | —            | ✅       |

Ohne den ioBroker-MCP weiß das Modell nicht, welche Geräte es gibt, und fängt an, Datenpunkt-IDs zu erfinden. Eine erfundene ID ergibt ein Widget, das stumm nichts anzeigt.

## Schritt 1 — Endpunkt aktivieren

ioBroker-Admin → **Instanzen** → `aura.0` → Konfiguration (Schraubenschlüssel) → Abschnitt **„KI-Zugriff (MCP)“**.

![](./assets/mcp-config.png)

| Feld                                  | Vorgabe   |                                                                                 |
| ------------------------------------- | --------- | ------------------------------------------------------------------------------- |
| MCP-Endpunkt aktivieren               | aus       | Ohne Haken antwortet `/mcp` mit `404`                                           |
| MCP-Token                             | leer      | Pflicht — ohne Token weist der Endpunkt jede Anfrage ab                         |
| Was die KI darf                       | Nur lesen | Berechtigungsstufe, siehe [unten](#berechtigungsstufen)                         |
| Token erzeugen                        | —         | Knopf; füllt Token und beide Client-Blöcke                                      |
| Client-Konfiguration — HTTP           | leer      | Für Claude Code und alles, was MCP über HTTP spricht                            |
| Client-Konfiguration — Claude Desktop | leer      | Derselbe Server über `mcp-remote`, für Clients, die nur lokale Prozesse starten |

Haken bei **MCP-Endpunkt aktivieren** setzen, danach erscheinen die übrigen Felder.

## Schritt 2 — Token erzeugen

**Token erzeugen** klicken (die Instanz muss laufen). Beide Blöcke stehen jetzt fertig nebeneinander. Links der HTTP-Block:

![](./assets/mcp-client-config.png)

```json
{
    "mcpServers": {
        "aura": {
            "type": "http",
            "url": "http://192.168.1.20:8082/aura/mcp",
            "headers": { "Authorization": "Bearer 8f3c…" }
        }
    }
}
```

Rechts derselbe Server für Claude Desktop, siehe [Schritt 3](#claude-desktop).

|                          |                                                                                                                                                           |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kopieren                 | Ins Feld klicken, Strg+A, Strg+C. Einen Kopier-Knopf kann ioBroker an einem mehrzeiligen Feld derzeit nicht anzeigen                                      |
| Sofort kopieren          | Nach dem Speichern steht in **beiden** Blöcken statt des Tokens ein Platzhalter. Die URL bleibt korrekt, den Token setzt du dann aus dem Feld darüber ein |
| Falsche URL?             | Läuft Aura hinter einem Reverse-Proxy oder unter einem Hostnamen, das Feld **Basis-URL** weiter oben setzen — es gewinnt gegenüber der erkannten Adresse  |
| `<ioBroker-IP>` im Block | Adresse wurde nicht erkannt, von Hand eintragen                                                                                                           |

Den vollständigen Block wie ein Passwort behandeln — er gibt Lese- und Schreibzugriff auf das Dashboard.

## Schritt 3 — Block in den KI-Client übernehmen

| Weg            |                                                                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Einfach sagen  | Den kopierten Block in den Prompt eines laufenden KI-Assistenten geben: „Füg diesen MCP-Server hinzu: …“ — Claude Code trägt ihn selbst ein |
| Claude Code    | `claude mcp add --transport http aura http://<ip>:8082/aura/mcp --header "Authorization: Bearer <Token>"`                                        |
| Claude Desktop | Kein HTTP-Server mit eigenem Header, deshalb über eine Brücke — siehe [unten](#claude-desktop)                                              |
| Andere         | Server-Typ „HTTP“ / „Streamable HTTP“, URL `…/mcp`, Header `Authorization: Bearer <Token>`                                                  |

### Claude Desktop {#claude-desktop}

Claude Desktop startet MCP-Server als lokale Prozesse. Der Umweg ist [`mcp-remote`](https://www.npmjs.com/package/mcp-remote); Node.js muss auf dem Rechner installiert sein, auf dem Claude Desktop läuft — `npx` holt `mcp-remote` selbst.

Den Block aus dem Feld **Client-Konfiguration — Claude Desktop** kopieren, dann Einstellungen → Entwickler → **Konfiguration bearbeiten** → `claude_desktop_config.json`.

::: warning Die Datei nicht ersetzen
`claude_desktop_config.json` enthält meist schon Einstellungen der App (`coworkUserFilesPath`, `preferences`, …) und eventuell andere MCP-Server. Aus dem kopierten Block gehört nur der **`"aura"`-Eintrag** in das bestehende `mcpServers`-Objekt — alles andere bleibt stehen.
:::

Vorher:

```json
{
    "globalShortcut": "",
    "preferences": { "sidebarMode": "chat" },
    "mcpServers": {
        "iobroker": { "type": "http", "url": "http://<ioBroker-IP>:8093/mcp" }
    }
}
```

Nachher — `"aura"` ist dazugekommen, der Rest unverändert:

```json
{
    "globalShortcut": "",
    "preferences": { "sidebarMode": "chat" },
    "mcpServers": {
        "iobroker": { "type": "http", "url": "http://<ioBroker-IP>:8093/mcp" },
        "aura": {
            "command": "npx",
            "args": [
                "-y",
                "mcp-remote",
                "http://<ioBroker-IP>:8082/aura/mcp",
                "--transport",
                "http-only",
                "--allow-http",
                "--header",
                "Authorization:${AURA_TOKEN}"
            ],
            "env": { "AURA_TOKEN": "Bearer 8f3c…" }
        }
    }
}
```

Gibt es noch kein `mcpServers`, den kopierten Block als Ganzes als neuen Schlüssel einhängen. Ist die Datei leer oder existiert sie nicht, kann der Block komplett hinein. Auf das **Komma** achten: Einträge im selben Objekt werden mit Komma getrennt, hinter dem letzten steht keins.

Danach Claude Desktop **vollständig beenden** und neu starten (Tray-Symbol, nicht nur das Fenster schließen).

|                         |                                                                                                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| URL                     | **Nicht** aus diesem Beispiel übernehmen — der Block aus der Instanz-Konfiguration trägt die richtige Adresse schon                                                       |
| `--transport http-only` | Ohne das versucht `mcp-remote` zuerst SSE, das Aura nicht anbietet                                                                                                        |
| `--allow-http`          | Nur nötig ohne HTTPS — also im LAN der Normalfall                                                                                                                         |
| Token über `env`        | Claude Desktop zerlegt `--header "Authorization: Bearer …"` am Leerzeichen; `Authorization:${AURA_TOKEN}` mit dem vollständigen Wert `Bearer <Token>` in `env` umgeht das |
| Aura ab 0.54.0          | Ältere Versionen antworten auf die OAuth-Suche von `mcp-remote` mit HTML, `mcp-remote` bricht dann mit `Unexpected token '<'` ab                                          |

Verbindung prüfen: „Welche Tabs hat mein Aura-Dashboard?“ — die Antwort kommt aus `aura_dashboard`.

### Über eine Web-Instanz {#web-instanz}

Der Endpunkt liegt unter der [Web-Instanz](settings#web-adapter-erweiterung-visu-app) als `<web-port>/aura/mcp`. Der Block aus der Instanz-Konfiguration nennt die richtige Adresse.

|                    |                                                                                                                                                    |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| URL                | `http://<ioBroker-IP>:<web-port>/aura/mcp`, mit HTTPS in der Web-Instanz `https://` |
| Umzug von Port 8095 | Block neu kopieren. Bei abgeschaltetem eigenem Port antwortet `:8095/mcp` mit einem Fehler, der die neue Adresse nennt |
| Eigener Port (veraltet) | Ist er noch an, nennt der Block `:8095/mcp`, bis er [abgeschaltet](settings#nur-uber-die-web-instanz) ist |
| Anmeldung von web  | Gilt für `/aura/mcp` nicht, der Endpunkt prüft nur den Aura-Token. Alle anderen Seiten unter `/aura/` bleiben hinter der Anmeldung                 |
| Web-Adapter        | **neuer als 9.2.0**, wenn in der Web-Instanz die Anmeldung aktiv ist. Ältere Versionen weisen den Aura-Token ab                                   |

## Schritt 4 — ioBroker-MCP einrichten {#iobroker-mcp}

Ohne ihn bleibt der Aura-MCP nutzlos. Adapter [`ioBroker.mcp`](https://github.com/ioBroker/ioBroker.mcp) installieren und eine Instanz anlegen.

|             |                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------- |
| Betriebsart | Eigenständig (eigener Port, Standard `8093`) oder als Erweiterung einer Web-Adapter-Instanz |
| Endpunkt    | `http(s)://<host>:<port>/mcp`                                                               |
| Anmeldung   | ioBroker-Benutzer (ACLs gelten) oder OAuth-Login im Browser                                 |

```json
{
    "mcpServers": {
        "iobroker": {
            "type": "http",
            "url": "http://192.168.1.20:8093/mcp"
        }
    }
}
```

Beide Einträge (`aura` und `iobroker`) gehören in dieselbe `mcpServers`-Sektion.

## Berechtigungsstufen

Jede Stufe schließt die vorherigen ein. Werkzeuge oberhalb der Stufe werden dem Modell gar nicht erst angeboten.

| Stufe               |                                                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Nur lesen           | Struktur, Widget-Schema, Messung, Validierung, Prüfbericht. Änderungen bietet das Modell als JSON zum manuellen Import an |
| Lesen und schreiben | Widgets, Tabs, Bereiche, Layouts, Popups, Gruppen und Vorlagen anlegen und ändern; Sicherungen zurückspielen              |
| …und umbenennen     | zusätzlich Layout, Bereich, Tab, Popup, Vorlage umbenennen (Slug bleibt)                                                  |
| …und löschen        | zusätzlich löschen — ein Tab nimmt seine Widgets mit, ein Bereich seine Tabs                                              |

Unterhalb von **…und löschen** wird auch ein Schreibvorgang abgelehnt, der vorhandene Widgets weglässt — das Weglassen würde sie entfernen.

Mit **Nur lesen** anfangen und erst erhöhen, wenn das Ergebnis überzeugt.

## Sicherungen

Vor jeder Änderung legt Aura eine Kopie der Konfiguration in `aura.0.backups` ab (`mcp-<Zeit>.json.gz`).

| | |
| --- | --- |
| Zusammenfassen | Änderungen innerhalb einer Minute teilen sich eine Sicherung — Zurückspielen nimmt alle zurück |
| Aufbewahrung | Instanz-Einstellung **MCP-Sicherungen behalten**: Anzahl (Standard 50) und Tage (Standard 30, 0 = kein Alterslimit); die neuesten 5 bleiben immer |
| Aufräumen | bei jeder Sicherung und beim Start der Instanz, auch alte unkomprimierte `mcp-*.json` |

## PIN-geschützte Bereiche und Tabs

Der Inhalt eines [PIN-geschützten](./editor#pin-schutz) Bereichs/Tabs liegt serverseitig im Tresor, nicht in der Konfiguration. Der MCP meldet ihn deshalb als **„PIN-geschützt, Inhalt nicht einsehbar"** — nicht als leer.

| Ohne Freigabe | Mit Freigabe |
| --- | --- |
| `aura_dashboard`: Anzahl Widgets + Endzeile | dito |
| `aura_tab`: nur Struktur (`id`, `type`, `gridPos`) | vollständiger Payload |
| `aura_measure`, `aura_rendered`: normale Zahlen | dito |
| `aura_review`: nicht geprüft, wird gezählt | dito |
| Schreiben: abgelehnt | Widgets ändern, hinzufügen, `aura_compact` |
| `aura_write_tab`: abgelehnt | **abgelehnt** — ersetzt den ganzen Tab |
| Löschen/Kopieren des Bereichs/Tabs: abgelehnt | abgelehnt |

Freigeben im Editor: Zahnrad des Bereichs bzw. des Tabs → Schalter **„Über MCP bearbeitbar"** (nur bei gesetzter PIN, Admin-Anmeldung nötig). Die PIN wird dafür nicht gebraucht und gehört nicht in den Chat. Bei einer gerade eingetippten, noch nicht gespeicherten PIN wird die Freigabe vorgemerkt und mit dem Speichern gesetzt.

| | |
| --- | --- |
| Gespeichert in | `security.json` (Tresor), nicht im Datenpunkt `config.dashboard` |
| Gilt | bis der Schalter wieder aus ist |
| Änderungen landen | im Tresor; im Frontend erst nach dem nächsten Entsperren sichtbar |
| Rückgängig | eine Vorversion je Ansicht im Tresor (`contentPrev`); die Sicherungen unter `aura.0.backups` enthalten geschützte Inhalte **nicht** |

**Widgets mit eigener Anzeige-PIN** ([Zugriffsschutz am Widget](./editor#pin-schutz-fur-widgets-und-aktionen)): Der MCP sieht nur Platz und Typ (`pinProtected`). Ändern lehnt er ab — nur Position und Größe (`aura_compact`). Keine Freigabe möglich. PINs anlegen oder zuweisen kann der MCP nicht.

## Schritt 5 — Loslegen

Einfach sagen, was gebaut werden soll:

- „Lege im Tab Wohnzimmer für jedes Licht eine Kachel an und darunter die Raumtemperatur.“
- „Bau mir aus den Fensterkontakten eine Statusübersicht.“
- „Sieh dir den Tab Energie an und sag, was besser ginge.“

Vor jedem Schreibvorgang prüft Aura das Widget gegen Schema, Datenpunkte und Zeilendarstellung — bei einem Fehler wird gar nicht geschrieben.

## Fehlersuche

| Symptom                                                      | Ursache                                                                                                                                                                                             |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `404`                                                        | Haken „MCP-Endpunkt aktivieren“ fehlt oder Instanz läuft nicht                                                                                                                                      |
| `503`                                                        | Endpunkt aktiv, aber kein Token gesetzt (steht auch als Warnung im Adapter-Log)                                                                                                                     |
| `401`                                                        | Der Client schickt gar keinen Token — Header `Authorization` fehlt                                                                                                                                  |
| `403`                                                        | Token im Client stimmt nicht mit dem in der Instanz überein                                                                                                                                         |
| `405`                                                        | Client spricht nicht MCP über HTTP (`/mcp` nimmt nur POST)                                                                                                                                          |
| Keine Verbindung                                             | Falsche Adresse — Endpunkt ist [`<web-port>/aura/mcp`](#web-instanz); Block aus der Instanz-Konfiguration neu kopieren                                              |
| `/aura/mcp` liefert `401 Unauthorized` oder die Anmeldeseite | Anmeldung in der Web-Instanz aktiv und Web-Adapter 9.2.0 oder älter — Web-Adapter aktualisieren                                                                             |
| `Unexpected token '<'` in Claude Desktop                     | Aura älter als 0.54.0 — die OAuth-Suche von `mcp-remote` bekam die Oberfläche statt einer Absage                                                                                                    |
| Claude Desktop zeigt den Server nicht                        | App nicht vollständig beendet, oder `node`/`npx` fehlt auf dem Rechner mit Claude Desktop                                                                                                           |
| Claude Desktop verhält sich nach dem Eintrag seltsam         | `claude_desktop_config.json` wurde durch den Block **ersetzt** statt ergänzt — die App-Einstellungen sind dann weg; nur der `"aura"`-Eintrag gehört in `mcpServers`                                 |
| `UND_ERR_CONNECT_TIMEOUT` / `ConnectTimeoutError`            | Die URL zeigt auf eine Adresse, die es im Netz nicht gibt — meist die Beispiel-IP aus dieser Seite statt der eigenen                                                                                |
| Modell erfindet Datenpunkte                                  | ioBroker-MCP fehlt oder zeigt auf eine andere Installation                                                                                                                                          |
| Widget bleibt leer                                           | Datenpunkt-ID existiert nicht — `aura_validate` bzw. `aura_review` darüber laufen lassen                                                                                                            |
| Änderung wird quittiert, ist aber nicht da                   | Ein Browser mit ungespeicherten Änderungen im Editor schreibt seinen Stand zurück. Aura liest jeden Schreibvorgang zurück und sagt es in der Antwort — Editor-Fenster schließen oder dort speichern |
| Modell meldet Überlappungen, das Dashboard sieht richtig aus | Die gespeicherten Positionen überlappen, das Frontend schiebt sie beim Anzeigen zusammen. Das Modell `aura_compact` laufen lassen                                                                   |
| Änderung ging daneben                                        | ioBroker-Admin → Objekte → `aura.0.backups`, oder das Modell eine Sicherung zurückspielen lassen                                                                                                    |
