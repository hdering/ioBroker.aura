# MCP-Endpunkt (Beta)

> **Beta.** Über diesen Endpunkt kann ein KI-Assistent das Dashboard verändern.
> Dabei kann einiges danebengehen: Widgets an der falschen Stelle, Optionen ohne
> die gewünschte Wirkung, ein überschriebener Tab. Vor jedem Schreibvorgang wird
> nach `<namespace>.backups` gesichert — das Ergebnis trotzdem ansehen. Nicht auf
> einem System aktivieren, dessen Störung man sich nicht leisten kann.

Aura stellt unter `POST /mcp` einen MCP-Server bereit, mit dem ein KI-Assistent
das Dashboard lesen und ändern kann. Zusammen mit dem **ioBroker-MCP** — der
Räume, Gewerke und Datenpunkte kennt — lässt sich ein Dashboard erzeugen, ohne
dass jemand Datenpunktlisten in einen Prompt kopiert.

## Voraussetzung

Der **ioBroker-MCP muss ebenfalls eingerichtet sein.** Nur er liefert die
Datenpunkte — dieser Endpunkt kennt keine. Ohne ihn weiß das Modell weder, welche
Geräte es gibt, noch in welchem Raum sie stehen, und fängt an, IDs zu erfinden;
eine erfundene ID geht als String durch und ergibt ein Widget, das stumm nichts
anzeigt. Beide MCPs müssen auf dieselbe ioBroker-Installation zeigen.

Das steht an drei Stellen: in der Instanzkonfiguration, in der Kurzanleitung und
in den `instructions`, die das Modell beim Verbinden bekommt — dort mit der
Anweisung, es zu sagen und aufzuhören, statt IDs zu raten.

## Arbeitsteilung

| Frage                                       | ioBroker-MCP | Aura |
| ------------------------------------------- | ------------ | ---- |
| Welche Datenpunkte, Räume, Gewerke gibt es? | ✅           | —    |
| Welche Widget-Typen, welche Optionen?       | —            | ✅   |
| Wie sieht das Dashboard heute aus?          | —            | ✅   |
| Ist dieses JSON gültig?                     | —            | ✅   |
| Ändern                                      | —            | ✅   |

Das Modell erfährt das nicht aus der Doku, sondern aus dem `instructions`-Block,
den der Server bei `initialize` mitschickt (`INSTRUCTIONS` in `lib/mcp/tools.js`).
Dort steht auch, dass beide MCPs auf **dieselbe** ioBroker-Installation zeigen
müssen — sonst baut das Modell ein Dashboard aus IDs, die hier nicht existieren.

## Einrichten

Die Instanzkonfiguration führt durch die Schritte (Kurzanleitung im Abschnitt
„KI-Zugriff (MCP)“; `staticText` rendert **kein** HTML, darum ein Eintrag
je Schritt statt einer `<ol>`):

1. Haken bei „MCP-Endpunkt aktivieren“
2. „Token erzeugen“ (Instanz muss laufen), speichern
3. Den erzeugten Block in die MCP-Konfiguration des KI-Clients übernehmen
4. Zusätzlich den ioBroker-MCP einrichten — der liefert die Datenpunkte
5. Sagen, was gebaut werden soll

Felder:

| Feld                    | Vorgabe       | Bedeutung                                                                        |
| ----------------------- | ------------- | -------------------------------------------------------------------------------- |
| MCP-Endpunkt aktivieren | **aus**       | Ohne Haken antwortet `/mcp` mit 404                                              |
| MCP-Token               | leer          | **Pflicht.** Ohne Token weist der Endpunkt jede Anfrage mit 503 ab               |
| Was die KI darf         | **Nur lesen** | `read` → `write` → `rename` → `delete`, jede Stufe schließt die vorherigen ein   |
| Token erzeugen          | —             | Knopf; erzeugt 32 Hex-Zeichen aus dem CSPRNG. Die Instanz muss laufen (`sendTo`) |
| Client-Konfiguration    | leer          | Wird vom Knopf mitbefüllt: der fertige `mcpServers`-Block zum Kopieren           |

Der Knopf baut den Block vollständig zusammen (`lib/mcp/clientConfig.js`):

- **Basis-URL** gesetzt → sie gewinnt, ohne doppelten Schrägstrich. Nur sie kennt
  einen Reverse-Proxy oder Hostnamen.
- sonst die **geroutete Adresse**: ein UDP-Socket wird auf eine öffentliche IP
  „verbunden“ — dabei wird kein Paket gesendet, der Kernel wählt nur die
  Quelladresse. Das ist die einzige Auskunft, die stimmt, wenn mehrere private
  Adressen existieren: auf einem Rechner mit VMware sehen `192.168.171.1`
  (Host-only) und `192.168.188.235` (LAN) gleich gut aus, und die Interface-Liste
  allein wählt das falsche.
- schlägt das fehl, die Interface-Liste, private Bereiche zuerst.
- **Protokoll** aus dem tatsächlich laufenden Server (`_httpsActive`), nicht aus
  `config.secure`: scheitert HTTPS beim Start, fällt der Server auf HTTP zurück
  und die Einstellung würde lügen.
- findet sich nichts, bleibt ein sichtbares `<ioBroker-IP>` stehen — eine
  offensichtliche Lücke ist besser als ein selbstbewusst falscher Host.

Die Logik liegt bewusst im Modul und nicht in `main.js`: eine Kopie im Test wäre
für immer grün geblieben, während `main.js` davon wegdriftet.

```json
{
    "mcpServers": {
        "aura": {
            "type": "http",
            "url": "http://192.168.188.168:8095/mcp",
            "headers": { "Authorization": "Bearer <Token>" }
        }
    }
}
```

Der Port ist der von Aura selbst (Standard 8095), nicht der des Web-Adapters.

**Über die Web-Adapter-Erweiterung** ist derselbe Endpunkt als `<web-port>/aura/mcp`
erreichbar. Ein KI-Client hat kein Konto bei der Web-Instanz, und mit eingeschalteter
Anmeldung beantwortet die OAuth2-Schicht von web jeden fremden Bearer-Token mit 401,
bevor die Anfrage eine Extension erreicht. Darum meldet `lib/webExtension.js` den Pfad
über `publicRoutes()` (web neuer als 9.2.0, `ioBroker.web/src/lib/publicRoutes.ts`).
web gibt ihn dann vor Body-Parser, OAuth2, Session und Login-Riegel an die Extension,
und die reicht ihn ungeparst an Port 8095 weiter. Gemeldet wird nur bei
`native.mcpEnabled`. Ändert sich das, schreibt der Adapter sein Instanzobjekt um, und
web startet neu und fragt erneut. Alle anderen `/aura/`-Pfade bleiben hinter der
Anmeldung von web. Test: `tools/tests/web-extension.mjs`, Abschnitt 3c.

Offen: Bei falschem Token (401 von Aura) suchen MCP-Clients an der Wurzel nach
`/.well-known/oauth-*`. Ist in web OAuth eingeschaltet, finden sie dort echte Metadaten
von web und versuchen womöglich einen OAuth-Ablauf statt einer klaren Fehlermeldung.
Mit gültigem Token tritt das nicht auf.

## Warum Token Pflicht ist

Auras Server hat **keine eigene Authentifizierung** — auch `/fs/read` ist offen.
Ein ungeschützter MCP-Endpunkt würde jedem im Netz die Dashboard-Konfiguration
zum Lesen und Ändern geben. Darum: aktiviert ohne Token = 503 plus Warnung im
Adapter-Log beim Start. Aktiviert und unbrauchbar ist schlimmer als aus, weil
nichts sonst in diesem Server die Anfrage abweisen würde.

Der Vergleich läuft längenunabhängig, damit ein falscher Token nichts über
Laufzeit verrät.

**Der Token steht in `protectedNative`.** Das Passwortfeld in der Konfiguration
verdeckt nur die Eingabe — am gespeicherten Wert ändert es nichts. Ohne
`protectedNative` läge der Token im `native` des Instanzobjekts, und das liest das
Frontend bei jedem Start (`App.tsx` holt `system.adapter.aura.*`): jeder Browser im
Netz bekäme ihn im Klartext. `mcpClientConfig` gehört genauso dazu — der Block
enthält denselben Token ein zweites Mal.

Das Feld „Client-Konfiguration" zeigt den Token **nur direkt nach dem Erzeugen** im
Klartext — genau dann wird er kopiert. Beim nächsten Adapterstart ersetzt
`maskClientConfig()` ihn durch einen Platzhalter (in der einen Schreiboperation auf das
eigene Instanzobjekt pro Start, `lib/ownInstanceObject.js`). Danach ist er
beim Öffnen der Seite nicht mehr lesbar, die URL bleibt aber korrekt.

Das räumt nebenbei ein zweites Problem ab: ein von Hand geänderter Token machte
den gespeicherten Block still falsch. Ohne Token im Block kann er nicht mehr
veralten. Das Maskieren ist idempotent — `maskClientConfig` liefert `null`, wenn
nichts zu tun ist, sonst schriebe der Adapter sein Instanzobjekt bei jedem Start
neu und würde sich selbst im Kreis neu starten.

## Berechtigungsstufen

Eskalierend, nicht unabhängig — die Reihenfolge folgt daran, wie schwer ein Fehler
rückgängig zu machen ist: Inhalt lässt sich aus der Sicherung neu schreiben, ein
Umbenennen zerstört keine Struktur, ein Löschen nimmt die Widgets mit. Vorgabe ist
`read`, MCP einzuschalten gewährt also zunächst gar nichts.

Werkzeuge oberhalb der Stufe erscheinen **gar nicht erst** in `tools/list` — ein
Werkzeug anzubieten und dann abzulehnen kostet eine Runde und lässt das Modell
rätseln. Die Prüfung sitzt trotzdem zusätzlich am Aufruf, weil ein Client eine
ältere Liste zwischengespeichert haben kann.

Die Stufe steht auch in den `instructions`: das Modell weiß beim Verbinden, was es
darf, und plant nichts, was es hinterher nicht ausführen kann. Auf `read` wird es
angewiesen, das JSON zum manuellen Import anzubieten.

| Werkzeug                              | Zweck                                                                                                          | Stufe        |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------ |
| `aura_dashboard`                      | Layouts, Bereiche, Tabs, Rastermaße, Spalten, Zielbildschirm                                                   | read         |
| `aura_widget_types`                   | Alle Typen kompakt, mit `group=` auf eine Kategorie eingegrenzt                                                | read         |
| `aura_widget_schema`                  | Optionen der genannten Typen, mit `brief=true` nur Namen und Typen; `customFrom=<layout>` druckt das Custom-Start-Raster | read         |
| `aura_tab`                            | Widgets eines Tabs inkl. `groupDefs` (`groupDefs: summary/none`, `images: full`)                                | read         |
| `aura_types`                          | Benannte Typen einzeln holen (`WidgetCondition`, `CustomCell` …) statt sie je Widget-Typ mitzuschleppen        | read         |
| `aura_measure`                        | Zeilen in Pixel, gegen die gemessene Höhe des Typs — Layout, Optionen und Zeilendarstellung, plus Tab-URL      | read         |
| `aura_rendered`                       | Was der Browser wirklich gezeichnet hat: Renderhöhe, Inhaltshöhe, Reserve, scrollt ja/nein — mit `probe: true` auch für einen Tab, den niemand offen hat, mit `fill: true` im ungünstigsten Fall | read         |
| `aura_validate`                       | Prüfung gegen Schema, Live-Datenpunkte, die Objekte dahinter und die Darstellung der Zeilen                    | read         |
| `aura_review`                         | Vorhandenes prüfen: Stil (`mode:"style"`) und Gesundheit (tote/leere/eingefrorene DPs, unwirksame Optionen)    | read         |
| `aura_add_widget`                     | Ein Widget an Tab, Popup oder Gruppe anfügen                                                                   | write        |
| `aura_write_tab`                      | Widgetliste eines Tabs ersetzen                                                                                | write        |
| `aura_create_tab`                     | Neuen Tab anlegen, leer oder gefüllt                                                                           | write        |
| `aura_create_section`                 | Neuen Bereich (Menüeintrag) anlegen, mit einem Start-Tab                                                       | write        |
| `aura_create_layout`                  | Neues Layout mit eigener URL anlegen, mit Bereich und Tab                                                      | write        |
| `aura_popups` / `aura_popup`          | Popup-Ansichten auflisten / eine lesen                                                                         | read         |
| `aura_write_popup`                    | Popup-Widgets ersetzen oder Ansicht anlegen (`create:true`)                                                    | write        |
| `aura_group` / `aura_write_group`     | Kinder einer Gruppe/Panels/Universal/Gerätekarte lesen bzw. ersetzen                                           | read/write   |
| `aura_update_widget`                  | Ein einzelnes Widget ändern — im Tab, im Popup oder in einer Gruppe                                            | write        |
| `aura_update_widgets`                 | Mehrere Widgets in einem Schreibvorgang ändern — eine Prüfung des Endzustands, eine Sicherung                  | write        |
| `aura_update_node`                    | Eigenschaften von Layout, Bereich oder Tab-Button: Icon, ausgeblendet, Marker, Aggregat-Anzahl, Bedingungen, Hintergrundbild | write        |
| `aura_icons`                          | Installierte ioBroker-Icon-Adapter, vis-2-Iconsets und eigene Icons (Set `aura`, #1064) als `iob:<adapter>/<pfad>`-IDs (#716)  | read         |
| `aura_web_components`                 | Installierte ioBroker-Web-Komponenten (`common.webComponents`): Tag, Adapter, Name, Größe, Einstellungen — die gültigen `wcTag`/`wcSettings` des Typs `webcomponent` | read         |
| `aura_find`                           | Widgets nach Datenpunkt, Typ oder Titel finden — über Tabs, Gruppen und Popups, inkl. Datenpunkten in Optionen | read         |
| `aura_replace_datapoint`              | Datenpunkt-Id in allen Widgets ersetzen (#681): `exact` oder `prefix` (Ordner), optional `layoutId`/`tabId`, `dryRun`; Zeitplan von Zeitschaltuhr/Countdown im Adapter wird mitgezogen | write        |
| `aura_copy_node`                      | Tab, Bereich, Layout oder Popup kopieren bzw. verschieben (`mode:"move"`)                                      | write        |
| `aura_reorder`                        | Layouts, Bereiche oder Tabs neu sortieren — die Reihenfolge muss vollständig sein                              | write        |
| `aura_copy_widget`                    | Ein Widget in einen anderen Tab kopieren oder verschieben (`mode:"move"`)                                      | write        |
| `aura_presets` / `aura_insert_preset` | Widget-Vorlagen auflisten / eine einfügen                                                                      | read / write |
| `aura_save_preset`                    | Ein vorhandenes Widget als Vorlage sichern                                                                     | write        |
| `aura_rename`                         | Layout, Bereich, Tab, Popup oder Vorlage umbenennen — der Slug bleibt, außer `slug` ist angegeben              | rename       |
| `aura_delete`                         | Widget, Tab, Bereich, Layout, Popup oder Vorlage löschen                                                       | delete       |
| `aura_backups` / `aura_restore`       | Sicherungen auflisten / eine zurückspielen                                                                     | read / write |

## Warum Validierung der eigentliche Gewinn ist

Eine falsch benannte Option ist sonst **unsichtbar**: Aura rendert das Widget und
ignoriert den Schlüssel. Hier wird daraus ein Befund, den das Modell selbst
korrigieren kann:

```
- widget: switch liest die Option "showTitel" nicht — sie bleibt wirkungslos — meintest du "showTitle"?. Mit "showTitel": null entfernen.
- widgets[2]: layout "dial" gibt es für switch nicht — erlaubt: default, card, compact, minimal, custom
- widgets[3]: Datenpunkt "hm-rpc.0.NOPE" gibt es in dieser ioBroker-Installation nicht
- widgets[1] ("a") und widgets[4] ("b") überlappen sich im Raster
```

Alle Schreibwerkzeuge validieren vorher und **schreiben bei jedem Fehler gar
nicht** — auch keine Sicherung.

### Fehler oder Warnung: was ein Schreiben verhindern darf

Aus der Praxis gemeldet, und es war der teuerste Befund der ganzen Liste: die
Regeln laufen über das **ganze** Widget, also blockierte eine einzige Option, die
seit ihrer Einführung umbenannt wurde, jede Änderung daran — auch eine reine
Verschiebung von `gridPos`. Ein Dashboard mit 52 solchen Altlasten (durch Kopien
entstandene Wetter-, Clock- und Universal-Widgets) war komplett unschreibbar,
und der Weg heraus hätte darin bestanden, an Widgets zu editieren, nach denen
niemand gefragt hatte.

Die Trennlinie liegt jetzt dort, wo sie hingehört:

| Befund                                                      | Stufe   | Grund                                                           |
| ----------------------------------------------------------- | ------- | --------------------------------------------------------------- |
| Option, die der Typ nicht liest (auch verschachtelt)        | Warnung | Aura verwirft sie ohnehin — sie war vor dem Schreiben schon tot |
| Falscher **Typ** auf einer bekannten Option                 | Fehler  | Das Widget liest den Schlüssel und bekäme etwas Unbrauchbares   |
| Option eine Ebene zu hoch (neben `options` statt darin)     | Fehler  | Die beabsichtigte Änderung würde nichts tun — und ist neu       |
| Unbekanntes Feld in einer verschachtelten Struktur          | Warnung | Gleiche Begründung wie oben, eine Ebene tiefer                  |
| Überlappung, die dieser Schreibvorgang **anlegt**           | Fehler  | react-grid-layout schiebt dann Widgets herum                    |
| Überlappung, die schon gespeichert war und unberührt bleibt | Warnung | Siehe `aura_compact` unten                                      |

Verloren geht dadurch nichts: die Warnungen stehen in derselben Antwort, mit dem
nächstliegenden gültigen Namen und dem Hinweis, dass `"key": null` sie entfernt.
`aura_review` sammelt sie zusätzlich unter `ignored-options` — der Bericht über
den Bestand ist die richtige Stelle dafür, nicht die Absage an einen Write.

### Die Fehler derselben Prüfung: `schema-drift`

Was der Validator einen **Fehler** nennt und kein Eimer oben eingesammelt hat,
landet im Health-Sweep unter `schema-drift`. Vorher fiel es auf den Boden, und
genau da klaffte das Loch: `layout: "framed"` lag gespeichert in einem Tab, vom
Editor dorthin geschrieben, und `aura_validate` lehnte denselben Wert als Fehler
ab — der MCP konnte einen Zustand nicht reproduzieren, den der Editor täglich
herstellt. Gemeldet hat es niemand, weil `aura_review` den Bestand nie gegen das
Schema geprüft hat.

Drift entsteht ausschließlich dort, wo der MCP **nicht** schreibt. Der Sweep über
das Gespeicherte ist deshalb die einzige Stelle, an der sie auffallen kann — und
sie fällt jetzt in beide Richtungen auf: ein Layout, das der Editor anbietet und
das Schema nicht kennt, ebenso wie eines, das im Schema steht und das Widget nie
liest (das rendert still den Standard).

Die Layouts kommen dafür aus **einer** Liste: `src-vis/utils/widgetLayouts.ts`.
Der Editor baut seine Auswahl daraus, `gen-widget-schema.mjs` führt sie aus, die
Doku-Tabelle in `docs/widgets/referenz.md` liest sie aus dem generierten Schema.
`test/widget-schema.test.js` hält die drei zusammen.

### Gespeicherte Überlappungen und `aura_compact`

Aus der Praxis gemeldet: eine Startseite, die **korrekt aussieht** und drei
Überlappungen im gespeicherten `gridPos` trägt. Beides stimmt — außerhalb des
Editors rendert das Frontend die y-Werte gar nicht, die es hat, sondern schiebt
die Widgets nach oben zusammen (`utils/gridCompact.ts`, react-grid-layout
`compactType: 'vertical'`). Im Editor ist der gespeicherte Stand dagegen der
gezeichnete, und beim ersten Anfassen fängt das Verschieben an.

`ctx.baselineWidgets` ist der gespeicherte Stand; eine Überlappung zwischen zwei
Widgets, deren `gridPos` dieser Schreibvorgang nicht anfasst, ist eine Warnung —
sonst verweigert ein seit Monaten so laufender Tab jede Änderung, auch die, die
das Problem behebt. `aura_compact` (Stufe `write`) schreibt die gerenderten
Positionen fest: **nur y**, x/w/h bleiben, die gespeicherte Reihenfolge bleibt,
und `dryRun: true` nennt die Verschiebungen vorher.

### Quittiert und doch nicht gespeichert

Aus der Praxis gemeldet: `aura_update_widget` antwortete „Widget geändert" samt
Sicherungsdatei, und der nächste Read zeigte weiter die alte Höhe; der zweite
Versuch griff. Ein Write, der als erledigt gemeldet wird und nicht da ist, ist
die schlechteste Antwort, die dieser Server geben kann — alles, was darauf
aufbaut, wird gegen ein Dashboard geplant, das es nicht gibt.

Die wahrscheinliche Ursache lässt sich von hier aus nicht verhindern: ein Browser
mit ungespeicherten Editor-Änderungen hält den Schlüssel als `dirty` und
übernimmt die eingehende Änderung nicht (richtig so), schreibt beim nächsten
Speichern aber seinen eigenen Stand zurück. **Auffallen** kann es: `confirmWritten()`
liest die Stelle nach jedem Write zurück und vergleicht; stimmt sie nicht, sagt
die Antwort das ausdrücklich statt zu quittieren.

**Dieselbe Eingabe, dasselbe Format.** Aus der Praxis gemeldet: `aura_validate`
antwortete auf ein nacktes Widget-**Array** mit „widget: kein Objekt" und
verlangte eine `aura-tab`-Hülle — während `aura_write_tab` im selben Gespräch
genau dieses Array annahm. `widgetListOf()` kennt jetzt alle Formen an einer
Stelle, und beide Werkzeuge nehmen dieselben:

| Eingabe                           | geprüft als                               |
| --------------------------------- | ----------------------------------------- |
| ein Widget-Objekt                 | Widget                                    |
| `[…]` (nacktes Array)             | Widgetliste (Überlappungen, doppelte Ids) |
| `{ widgets: […] }`                | Widgetliste                               |
| `{ tab: { widgets: […] } }`       | Widgetliste                               |
| `{ _type: "aura-tab", tab: {…} }` | Import-Hülle, hier **mit** `name`         |

`validateWidgetList()` trägt jetzt die Regeln, die vom **Ergebnis** sprechen
(jedes Widget einzeln, doppelte Ids, Überlappungen); `validateTab()` prüft
darüber nur noch die Hülle. Der `name` gehört ausdrücklich zur Hülle: bei
`{ widgets: […] }` kommt er vom Ziel-Tab, ihn dort zu verlangen hieße, ein
gültiges Schreib-Payload abzulehnen. Nebenbei stimmten auch die Datenpunkt-Reads
nicht: der Handler holte die Widgets mit einer eigenen Fallunterscheidung, in der
das Array fehlte — die Objekte einer so übergebenen Liste wurden also nie
gelesen.

**Der richtige Name genügt nicht: er muss auch bei der richtigen Darstellung
stehen.** Aus der Praxis gemeldet: `trueLabel`/`falseLabel` auf einer Zeile mit
`displayType: "value"`. Der Schlüssel existiert, das Schema nimmt ihn, und
gezeichnet wird er nie — der Editor bietet die Felder dort nicht einmal an
(`usesOnOffLabels()` in `entryControls.tsx`), ein geschriebenes Payload trägt sie
trotzdem. `entryDisplayFindings()` in `validate.js` prüft deshalb die Felder, die
nur **eine** Darstellung liest:

| Felder                                             | gelesen von                                   |
| -------------------------------------------------- | --------------------------------------------- |
| `trueLabel`, `falseLabel`, `trueIcon`, `falseIcon` | `switch` (und `auto` auf einem booleschen DP) |
| `states`                                           | `states`                                      |
| `presets` und die `presets*`-Felder                | `buttons`, `select`                           |

Warnung, kein Fehler — der Schlüssel ist gültig, nur wirkungslos. Gruppiert nach
Darstellung (sechzehn Zeilen desselben Fehlers sind ein Befund, mit maximal sechs
genannten Zeilen) und gültig für die Zeilen **und** den listenweiten Block
`entryDisplay`; der bekommt zusätzlich einen Hinweis, wenn er selbst keinen
`displayType` nennt — dann greift er gar nicht (`listDisplayApplies()`).

Zwei bewusste Ausnahmen, damit kein Fehlbefund entsteht: `layout: "minimal"`
wertet das AN/AUS-Paar selbst aus (die Pille zeichnet kein Bedienelement, siehe
`ListWidget`), und `auto` bleibt bei den Labels außen vor, weil die Darstellung
dort erst aus der Rolle des Datenpunkts entsteht. Neue Zeilen in der Tabelle nur
mit Blick in den Renderpfad — ein Befund auf einer funktionierenden Zeile ist
schlimmer als keiner.

## Optionen, die das Widget nie liest

Aus der Praxis gemeldet, und der Anfang war eine fehlende Messung: die statische
Liste führte `showEntryLastChange` im Schema, die Option tut dort aber nichts.
Im Browser nachgesehen — und es waren nicht eine, sondern **zwanzig**:
`maxRows`, `entryDisplay`, `groupByRoom`, `subDpTemplate`, `showMore`,
`cardMinWidth`, die `filter*`-Felder der Discovery, die Raumüberschriften …
alles Optionen der **dynamischen** Liste.

Ursache: `extractOptionKeys()` folgt Imports drei Ebenen tief, weil ein Widget
seine Optionen oft in einem Helfer liest (`listFilter.ts` liest
`opts.valueFilter`). `ListWidget` importiert aber `resolveName` aus
`AutoListWidget` — ein einziger Import, und die Reads der dynamischen Liste
landeten als Optionen der statischen. Dieselbe Mechanik traf `camera` und
`autolist` (über `entryControls` → `EnumWidget`) und `trashSchedule` (über
`TrashWidget`).

Die Regel ist jetzt: **niemals in eine andere Widget-Datei laufen** — deren
Optionen gehören ihr. Ergebnis: 45 Phantom-Optionen weg (1783 → 1738), geprüft
je Widget, dass keine davon in der eigenen Datei gelesen wird.

Zwei Folgen im Server selbst, beide gemessen statt vermutet:

- `capped()` in `measure.js` wendet `maxRows` nur noch auf die Typen an, die es
  **lesen** (`autolist`, `statusoverview`, `jsontable`). Vorher meldete eine
  statische Liste mit `maxRows: 4` vier Zeilen, während neun gezeichnet werden —
  der umgekehrte Fehler zu allen anderen hier: eine zu KLEINE Zahl, und die Liste
  scrollt.
- Ein Payload mit einer dieser Optionen ist jetzt ein Fehler („liest die Option
  … nicht") statt einer stillen Nichtwirkung. Das ist genau die Klasse, für die
  dieser Validator existiert — sie stand nur im Schema und war deshalb unsichtbar.

## Warum Rezepte danebenstehen

Validierung sagt, was **erlaubt** ist. Nichts sagte, was **gut** ist — und das
Ergebnis war reproduzierbar: `autolist` dokumentiert 115 Optionen, alphabetisch,
ohne Gewichtung und ohne ein einziges Beispiel. Ein Modell füllt darin die
Pflichtfelder und hört auf. Ganze Räume kamen als Reihe nackter `value`-Kacheln
heraus, während Bedingungen, Farbschwellen, Zweitzeilen und die Zeilen-
Darstellungen der Listen ungenutzt im Schema lagen.

`lib/mcp/recipes.js` hält deshalb fertige, gültige Widgets: Raumliste,
gemischte Gerätliste, Tagesbericht per Datenpunkt (publishCount), Wertkachel mit Schwellen und Bedingung, Verbrauchsbalken,
Zwei-Achsen-Verlauf, Statusübersicht (auch mit Batterie-Merkliste), Thermostat-Rundskala, Füllstand, Multiroom-
Audio, bedienbares HTML und ein kompletter Raum-Tab. Jedes Rezept sagt dazu, **wofür** es gedacht ist und
**welche billigere Bauweise** es ersetzt — das ist der Teil, der die Wahl
verschiebt. `aura_recipes` ohne `id` listet sie, mit `id` kommt das vollständige
JSON.

Zwei Entscheidungen dazu:

- **Datenpunkt-Ids sind `%…%`-Platzhalter.** Ein Rezept mit plausibel aussehenden
  echten Ids wird wörtlich geschrieben — genau der Fehler, vor dem die
  `instructions` warnen. Ein Platzhalter kann nicht für eine Id gehalten werden,
  und `aura_validate` benennt ihn, wenn einer überlebt. Bei der statischen Liste
  **ist** `entries[].id` der Datenpunkt; ein eigenes `datapoint`-Feld gibt es je
  Zeile nicht.
- **Der Test validiert jedes Rezept gegen das echte Schema.** Beispiele werden
  kopiert; eines mit einem Tippfehler lehrt den Fehler jedem Modell, das es liest.
  Wird eine Option umbenannt, muss das hier auffallen und nicht im Dashboard eines
  Nutzers.

In den `instructions` steht der Schritt vor der Schemaabfrage, zusammen mit dem
Hinweis, einen vorhandenen Tab per `aura_tab` als Stilvorlage zu lesen: das eigene
Dashboard des Nutzers ist die bessere Vorlage als jede mitgelieferte.

**Multiroom kam später dazu.** Aus der Praxis gemeldet: zehn Rezepte, keins für
Medien — also wurde ein Musik-Tab direkt aus dem Schema gebaut, mit `showTitle`
am Player (wirkungslos, siehe `onlyLayouts`) und drei Runden Höhenraten. Das
Rezept `multiroom` zeigt einen Player in `default` und einen in `compact`, die
Chips als Direktwahl, `muteViaVolume` für Alexa — und sagt in den Hinweisen, dass
Geräte über `list_devices` des ioBroker-MCP kommen und nicht über
`search_objects`: eine Namenssuche nach einem Echo liefert jedes Wecker-,
Erinnerungs- und Timer-Unterobjekt mit. Derselbe Satz steht in den
`instructions`.

## Der Rückblick auf das, was schon da ist

Rezepte helfen beim Bauen. Für die Tabs, die es längst gibt, tun sie nichts — und
genau dort sieht man das Problem: die Kachelreihe je Raum, Zahlen ohne guten und
schlechten Bereich, der Zähler als Rohwert. Ein Modell sieht die gerenderte Seite
nicht und kann davon nichts von selbst bemerken.

`aura_review` (`lib/mcp/review.js`) macht aus der Konfiguration Befunde:
Kachelreihe ab fünf Einzelwert-Widgets, Kontaktkacheln ohne Statusübersicht,
Zahl ohne `colorThresholds`/`conditions`/`badges`, Zählerstand statt Verbrauch
(erkannt an Einheit **oder** Id), Balkenreihe ohne `aggregate`, Thermostat ohne
`actualDatapoint`, Liste ohne Zeilenregeln und Zweitzeile, und — nur wenn sonst
nichts in diese Richtung gemeldet wurde — dass im ganzen Tab nichts auf irgendetwas
reagiert. Jeder Befund nennt die Widget-Ids und das Rezept, das ihn behebt.

Die Kachelreihe zählt dabei nur die **nackten** Kacheln. Zwei Regeln zogen sonst
gegeneinander: „Zahl ohne guten oder schlechten Bereich" verlangt eine Schwelle,
eine Bedingung oder ein Badge — und die Kachelreihe schlug danach vor, genau die
Kachel in eine Listenzeile zu falten, wo diese eigene Reaktion verloren geht.
Gemeldet wurde es an einer bewussten Kennzahlenzeile: fünf Kacheln, die über
`conditions[].elements` einzeln auf ihren Wert reagieren. Eine Listenzeile kann
das je Zeile nicht, der Vorschlag war also einer für ein schlechteres Dashboard —
und er kam bei jedem Review wieder. `isConfiguredTile()` nimmt Kacheln mit
`conditions`, `colorThresholds`, `badges` oder Zonen darum aus; stehen daneben
noch fünf nackte, wird weiter gemeldet, und die Begründung sagt, wie viele
ausgenommen sind und warum. Das ist kein Urteil über die Qualität der
Konfiguration — nur die Feststellung, dass jemand dieser einen Kachel absichtlich
ein eigenes Verhalten gegeben hat.

Bewusst nur **mechanisch Prüfbares**. Ein Befund, den man am JSON nachrechnen
kann, ist überprüfbar; „das wirkt unruhig" wäre geraten. Und es bleiben
Vorschläge: der Antworttext sagt ausdrücklich, dem Nutzer die Liste zu zeigen und
nur zu ändern, was er will — mit `aura_update_widget`, damit die übrigen Optionen
stehen bleiben.

## Der Gesundheitscheck: was schon da ist, gegen Schema und Anlage

Der Rückblick oben ist Geschmack in mechanischer Form. Daneben steht die zweite
Hälfte von `aura_review` (`mode: "health"`, `lib/mcp/audit.js`): kein Urteil über
den Aufbau, sondern die Frage, ob das Konfigurierte überhaupt noch funktioniert.

Ohne `tab` läuft sie über **alle** Tabs, Popup-Ansichten und Gruppen-Definitionen
und meldet:

| Befund                                   | Warum er sonst niemandem auffällt                                               |
| ---------------------------------------- | ------------------------------------------------------------------------------- |
| Datenpunkt existiert nicht               | Widget rendert, zeigt nichts, meldet nichts                                     |
| Datenpunkt ohne Wert (`null`)            | Angelegt und nie beschrieben                                                    |
| Datenpunkt seit >14 Tagen unverändert    | Mehrere DP-Generationen fürs gleiche Gerät, das Widget hängt an der alten       |
| Diagramm-Datenpunkt ohne Aufzeichnung    | Kein History-Adapter aktiv oder die falsche Instanz eingestellt — leerer Rahmen |
| Datenpunkt passt nicht zum Widget        | Schalter auf `write:false`, Zahl-Widget auf Text, Regler ohne min/max           |
| Option, die das Widget nicht liest       | Wird beim Rendern verworfen — hat früher gewirkt, unter anderem Namen           |
| Einstellung eine Ebene zu hoch           | `conditions`/`badges` direkt aufs Widget geschrieben                            |
| Doppelte Widget-Id                       | Geteilter Laufzeit-Zustand, Klickaktion trifft beide (#606)                     |
| Gruppe ohne gespeicherte Kinder          | Import ohne `groupDefs`, Restore ohne den Schlüssel                             |
| Leerer Tab, verwaiste Gruppen-Definition | Menüeintrag ohne Inhalt, Reste gelöschter Gruppen                               |

Die Datenpunkte werden dafür **lose** gesammelt (`collectDatapointRefs` mit
`loose: true`): auch `entries[].id`, `subDps[].id` und die `…Dp`-Felder in
verschachtelten Strukturen — dort steckt in einem gewachsenen Dashboard das
meiste. Trennzeilen und Regel-Ids sind ausgenommen, sonst wäre jede Bedingung ein
„toter Datenpunkt". Für den strengen Pfad (`aura_validate`, blockiert Schreiben)
gilt nur, was das Schema ausdrücklich als Datenpunkt markiert hat — deshalb
markiert `gen-widget-schema.mjs` inzwischen auch Feldnamen in benannten Typen
(48 Felder: `statusDp`, `latDp`, `datapoint` in `ConditionClause` …), aber
bewusst **kein** `id`.

Alles Warnungen, keine Fehler: ein unveränderter Zählerstand ist normal, ein
umbenanntes Gerät nicht — die Entscheidung bleibt beim Nutzer.

## Passt der Datenpunkt zum Widget?

`lib/mcp/dpFit.js` liest die Objekte hinter den Datenpunkten, die eine Nutzlast
nennt (nur die, nicht die ganze Anlage), und vergleicht:

- Schalter/Dimmer/Slider auf einem Datenpunkt mit `write: false` — der Knopf tut
  dauerhaft nichts
- `switch` auf einem `number` ohne `onValue`/`offValue`, `gauge` auf einem `string`
- Dimmer/Slider/Knob/Rollladen ohne `min`/`max` — weder im Objekt noch im Widget,
  dann rechnet das Widget mit 0–100 und schreibt Werte, die das Gerät ablehnt
- `enum`-Werte, die nicht in `common.states` stehen
- Preset-Werte mit falschem Typ

**Nicht nur `widget.datapoint`.** Genau hier war die gefährlichste Lücke, aus der
Praxis gemeldet: `hm-rpc.1.…3.STATE` (ein SWITCH_TRANSMITTER, `write: false`) ging
als Schalter**zeile** einer Liste durch, `aura_validate` sagte „keine
Beanstandungen", und der Schalter hätte stumm nichts getan. Geprüft wurde nur der
Datenpunkt des Widgets selbst — eine Liste ist aber ein Widget mit zwanzig
Bedienelementen darin.

`writeRefs()` sammelt deshalb alles, worauf ein Klick **schreibt**:

| Quelle                       | geprüft                                                                                                                                                                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Listenzeile (`entries[].id`) | wenn ihr `displayType` (oder listenweit `entryDisplay`) ein Bedienelement ist: `switch`, `slider`, `shutter`, `stepper`, `buttons`, `momentary`, `datepicker`, `input`, `select` — und die Zeile nicht `writable: false` sagt |
| Rollladen                    | `openDp`, `closeDp`, `stopDp`, `tiltDp` bzw. je Zeile `shutterUpDp`, `shutterDownDp`, `shutterStopDp`, `shutterTiltDp`                                                                                                        |
| Lampe                        | `switchDp`, `brightnessDp`, `colorDp`, `hueDp`, `temperatureDp`, `effectDp`, …                                                                                                                                                |

Bewusst **nicht** „jedes Feld, das auf `Dp` endet": neben jedem dieser Felder
liegt ein `…ActualDp` / `…ActivityDp` / `statusDp`, das vom Gerät zurückgelesen
wird und `write: false` sein **soll**. Eine Warnung darauf würde dem Leser
beibringen, die Warnung zu ignorieren. `displayType: 'auto'` bleibt ebenfalls
aussen vor — was daraus wird, entscheidet erst die Rolle zur Laufzeit.

**Zwei Wege, auf denen die Prüfung selbst falsch lag** — beide aus der Praxis
gemeldet, beide dieselbe Sorte Schaden: ein Befund auf einer richtigen Zeile.

1. `states` stand in der Tabelle der Bedienelemente. Es ist eine
   **Lese**-Darstellung: `StateDisplay` zeichnet aus der Wertzuordnung einen
   Chip und schreibt nirgends. Ein Raum voller Rauch- und Wassermelder — nur
   lesbare States, für die Anzeige zugeordnet, genau der Zweck der Darstellung —
   ergab neun Hinweise, jeder davon unbegründet. `contact`, `time` und `value`
   standen aus demselben Grund nie darin.
2. `writable: false` wurde nicht ausgewertet. Das Feld ist die Zeile, die sagt
   „ich schreibe nicht" — ihr danach zu erklären, ihr Bedienelement sitze auf
   einem nur lesbaren Datenpunkt, wiederholt bloß die eigene Angabe.

Das Feld hält das Frontend allerdings nur zur Hälfte: `SwitchControl` und
`SliderControl` bekommen es als Prop (der Regler zeigt dann seinen Wert statt
des Balkens), der `auto`-Pfad sichert seinen Toggle — die reichen Bedienelemente
(`shutter`, `stepper`, `buttons`, `momentary`, `select`, `input`, `datepicker`)
sehen es überhaupt nicht und zeichnen auf einer als lesend deklarierten Zeile
weiter ein bedienbares Feld. Damit das Wort-für-Wort-Nehmen oben das nicht
verdeckt, sagt `entryDisplayFindings()` es an genau diesen Darstellungen
ausdrücklich (`onlyFor` + `onlyValue: false` in `ENTRY_DISPLAY_FIELDS`) — auf
einer Lese-Darstellung ist das Feld harmlose Absicht und darum kein Befund.

Damit das überhaupt greifen kann, holen die Werkzeuge die Objekte jetzt mit
`collectDatapointRefs(..., { loose: true })`: `entries[].id` ist im Schema nicht
als Datenpunkt markierbar, ohne Trennzeilen mitzunehmen. Eine synthetische Id hat
kein Objekt und erzeugt darum auch keinen Befund. Und `light` fehlte in `EXPECT`
ganz — eine Lampe auf einem nur lesbaren Datenpunkt lief sauber durch.

Dazu die Prüfung, die am wenigsten nach Fehler aussieht: **Diagramm auf einem
Datenpunkt, den niemand aufzeichnet.** Die Id existiert, der Typ ist eine Zahl,
die Optionen sind richtig geschrieben — und das Diagramm zeichnet dauerhaft einen
leeren Rahmen, weil in `common.custom` kein `history.`/`influxdb.`/`sql.`-Eintrag
aktiv ist. `historyReads()` sammelt dafür, was ein Widget wirklich bei der History
abfragt: beim einfachen `chart` den eigenen Datenpunkt, beim `echart` je Serie —
und nur, wenn die Serie überhaupt aus der History liest (`source: 'json'` und
`echartMode: 'json'` lesen den Datenpunktwert selbst, dort wäre die Warnung
falsch). Eine Formel-Reihe (`source: 'formula'`, #930) liest jeden ihrer `formulaInputs` aus der History — jeder Eingang wird einzeln geprüft, mit seinem eigenen `historyInstance` oder dem der Reihe. Zweiter Fall: ein gesetztes `historyInstance`, das diesen Datenpunkt
nicht aufzeichnet — die Abfrage geht an die falsche Instanz und liefert nichts.
Die Regel ist wörtlich die des Frontends (`detectHistoryAdapters` in
`hooks/useChartHistory.ts`), damit Prüfung und Anzeige nicht auseinanderlaufen.

Der Pfad nennt die Serie mit ihrer **Id** — `Reihe s1`, so wie sie in der Config
steht und wie `aura_measure` und der Editor sie zeigen. Ohne Id bleibt der
**gespeicherte** Index: erst indexieren, dann filtern, sonst verschiebt eine
JSON-Serie in der Mitte alle Nummern dahinter. Der Satz nennt am Ende, was leer
bleibt — beim Diagramm „das Diagramm bleibt leer", bei der Energiebilanz „die
Auswertung bleibt leer".

Dieselbe Prüfung gilt für die **Energiebilanz**: jeder Eintrag mit einem
`aggregate` ausser `last` ist eine History-Abfrage (`last` kommt aus dem
Live-State, Issue #596), der `totalDatapoint` eines Balkens immer.

Dritter Fall, der auch den ioBroker selbst betrifft: der `custom`-Eintrag nennt
eine Instanz, die es **nicht mehr gibt** (`history.0` auf einem System mit nur
`influxdb.0`). Dann zeichnet niemand auf, und eine History-Abfrage darauf
schlägt nicht fehl, sondern haengt bis zum Timeout des Clients.
`readLoggingInstances()` liest die vorhandenen Instanzen einmal; `aura_dashboard`
nennt sie jetzt auch — vorher gab es nirgends eine Liste, aus der ein Modell den
Instanznamen nehmen konnte.

Nebenbei geschlossen: `EChartSeriesConfig.datapointId` fiel durch jede
Datenpunkt-Erkennung, weil „endet auf Id" keine Datenpunkt-Regel ist — die eine
Option, die ein Dutzend Ids trägt, war damit ungeprüft. `DP_KEY` im Generator
kennt jetzt auch `datapointId` (50 markierte Felder statt 48), ein Tippfehler in
einer Serie ist also ein Fehler und keine leere Kurve.

Geprüft wird das **beim Schreiben**, nicht nur auf Nachfrage. `aura_validate`
las die Objekte hinter den Datenpunkten schon eine Weile, die Schreib-Werkzeuge
nicht: `validateWidgets()` gab nur `knownDatapoints` weiter, und `aura_write_tab`
und `aura_update_widget` bauten ihren Kontext sogar von Hand. Ein Diagramm auf
einem nicht aufgezeichneten Datenpunkt ging damit wortlos durch — genau
verkehrt, denn beim Bauen ist es noch zu ändern. Jetzt sammelt
`validateWidgets()` die Referenzen selbst und liest Objekte plus
`readLoggingInstances()`; `strictIndices` begrenzt dabei auch das Nachlesen,
damit ein Widget mehr an einem gewachsenen Tab nicht zweihundert Objekte liest.

Immer Warnungen. Das ioBroker-Objekt ist eine Behauptung: Adapter setzen `write`
falsch, viele Anlagen schalten mit 0/1, und ein Bereich darf auch im Widget
stehen. Ein verweigerter Schreibzugriff wäre schlimmer als der Fehler.

## Zwei Fehlbefunde, die teurer waren als die Lücke

**Element-Ids sind keine Datenpunkte.** Die lose Sammlung nahm für eine Liste von
Typen jedes `id`/`dp` — und `id` heisst je Typ etwas anderes: bei einer
Listenzeile ist es der Datenpunkt, bei einem Badge (`b-ph-offline`), einer
Diagramm-Serie (`s-tempout`) oder einem Chip ist es ein Schlüssel, und der
Datenpunkt steht daneben in `dp` bzw. `datapointId`. Ergebnis waren 23
Falschmeldungen auf einem Tab, der sauber validiert — und die eine echte Meldung
ging darin unter. Jetzt entscheidet `LOOSE_DP_FIELDS` **pro Typ**, welches Feld
einen Datenpunkt hält. Umgekehrt fehlte `dp` ganz: die Regel kannte nur das
Suffix `…Dp`, also war der Datenpunkt von Badges, Chips, Karussell-Einträgen und
Slider-Aktionen von keiner Prüfung erreichbar. `DP_KEY` kennt jetzt auch `dp`
(56 markierte Felder).

**Trennzeilen** wurden über `type === 'divider'` erkannt — das Feld heisst
`divider: true` (`isDivider` in ListWidget). Jede Trennzeile im Feld kam damit als
toter Datenpunkt zurück; der Test hatte die falsche Regel festgeschrieben.

**Eine Momentanleistung ist kein Zählerstand.** `…consumption` in **W**
(`role: value.power`) wurde als „Zählerstand statt Verbrauch" gemeldet, weil der
Name das Wort enthielt. `looksLikeCounter()` entscheidet jetzt nach Belegen:
Einheit (aus Widget **oder** Objekt) in beide Richtungen — Wh/kWh/m³ ja, W/A/V/%/°C
nein —, dann die Rolle (`value.energy`/`counter` ja, `value.power` & Co. nein),
und erst wenn beides fehlt, darf der Name mitreden. Dafür liest `aura_review`
jetzt auch für den Stil-Teil die Objekte.

## Größen: gemessen, nicht geschätzt

Die eine Sache, die ein Modell nicht sehen kann. Es schreibt `gridPos.h` in
Zeilen, der Browser rendert Pixel, und eine Liste, die nach neun von sechzehn
Zeilen abgeschnitten ist, sieht im JSON genauso richtig aus wie eine passende.

`tools/schema/measure-widget-metrics.mjs` (`npm run metrics`) rendert dafür jeden
Typ **in der echten Oberfläche** über den `__auraShot`-Harness — Raster mit 2 px
Zeilenhöhe für die Auflösung, normale 20 px Spalten für eine realistische Breite
— und geht mit der Höhe nach unten, bis der Inhalt nicht mehr passt. „Passt"
heißt zweierlei: nichts scrollt im Widget, und nichts wird außerhalb der Karte
gezeichnet. Das zweite ist der Punkt, an dem die Kacheln hängen: sie scrollen
nicht, sie stehen über.

Der Lauf geht **abwärts** von einer Höhe, die passt, nie als Binärsuche — ein
Diagramm bei 30 px rendert überhaupt keine Achse und würde „passt" melden.

Ergebnis: `public/ai/aura-widget-metrics.json`, gemessen z. B.

| Typ             | Messung                                          |
| --------------- | ------------------------------------------------ |
| `list`          | 66 px + 33 px je Zeile (Standardform)            |
| `jsontable`     | 86 px + 27 px je Zeile                           |
| `value`         | mind. 72 px (3 Zeilen im Standardraster)         |
| `gauge`         | mind. 162 px (6 Zeilen)                          |
| `thermostat`    | mind. 144 px                                     |
| `echart`        | mind. 58 px, **brauchbar ab 222 px** (8 Zeilen)  |
| `chart`         | mind. 146 px, **brauchbar ab 244 px** (9 Zeilen) |
| `mediaplayer`   | mind. 142 px                                     |
| `energiebilanz` | mind. 224 px (ein Balken aus zwei Einträgen)     |
| `chips`         | mind. 78 px (vier Chips in einer Reihe)          |
| `carousel`      | mind. 96 px                                      |

`aura_measure` (`lib/mcp/measure.js`) rechnet damit gegen das Raster **dieses**
Dashboards (`h × rowHeight + (h−1) × gap`) und antwortet pro Widget mit
„passt / knapp / ZU KLEIN, es fehlen N px → h=M".

### Vier Typen wurden **leer** gemessen

Aus der Praxis gemeldet („`aura_measure` misst chips, mediaplayer, energiebilanz
und carousel nicht", und „ein Diagramm auf h=5 hat 59 px Zeichenfläche, gemeldet
wird ‚passt, 80 px Luft'"). Der Grund war in allen Fällen derselbe und schlimmer
als eine fehlende Messung: der Messstand hatte den Typ **ohne Inhalt** gerendert
und die Höhe seines Leerzustands als Mindesthöhe abgelegt.

| Typ             | vorher | Ursache                                                | jetzt                       |
| --------------- | ------ | ------------------------------------------------------ | --------------------------- |
| `chips`         | 44 px  | `OPTIONS_FOR` setzte `items`, die Option heißt `chips` | 78 px                       |
| `chart`         | 52 px  | kein `historyInstance` → „Keine Daten" in jeder Höhe   | 146 px, brauchbar ab 244 px |
| `echart`        | 52 px  | kein `echartMode`, keine Serien-Instanz                | 58 px, brauchbar ab 222 px  |
| `mediaplayer`   | —      | stand ohne Optionen in `SKIP`                          | 142 px                      |
| `energiebilanz` | —      | stand in `SKIP`                                        | 224 px                      |
| `carousel`      | —      | Begründung „Inhalt sind andere Widgets" war falsch     | 96 px                       |

Damit das nicht wieder passiert, gibt es `CONTENT` im Messstand: pro Typ das
Element, das **da sein muss**, damit eine Höhe als passend gilt. Das ist keine
Vorsichtsmaßnahme, sondern ein echter Befund — recharts zeichnet die Kurve unter
etwa 150 px Karte gar nicht mehr und meldet dabei **keinen** Überlauf, der
Abstieg lief also fröhlich bis 52 px durch. Eine fehlende Serie ist Inhaltsverlust
und gehört damit in die harte Mindesthöhe, nicht in eine Fußnote.

Nebenbei: die Abbruchbedingung „zwei gleiche Messwerte" reicht für Layout, nicht
für ein Diagramm — das holt seine History **nach** dem Mount, die ersten zwei
Messwerte einer beliebig hohen Karte sind beide „noch keine Kurve", identisch,
und der Abstieg gab den ganzen Typ auf. Solange etwas fehlt, wird jetzt bis zum
Ende der Schleife gemessen.

### `usablePx`: die einzige Zahl hier, die eine Empfehlung ist

Ein Diagramm verliert **nie** Inhalt: eCharts und recharts zeichnen in jede Box,
die sie bekommen. „Wird etwas abgeschnitten" ist dort also längst erfüllt, bevor
das Diagramm lesbar ist. Deshalb tragen diese Typen eine zweite Zahl,
`minimum.<type>.usablePx` — die Höhe, bei der die Zeichenfläche erstmals
`$meta.usablePlotPx` (140 px) erreicht. Alles andere hier ist eine Kante, die
gemessen wurde; das hier ist eine gesetzte Schwelle, und die Antwort sagt es
auch so. `MIN_PLOT_PX` im Messstand ist die eine Zeile, an der man dreht.

Für den Verdikt nimmt `aura_measure` die brauchbare Höhe, nennt aber die harte
daneben: „brauchbare Mindesthöhe … Abgeschnitten wird erst unter 58 px —
dazwischen zeichnet das Diagramm, nur ist nichts mehr ablesbar."

### `compact` ist eine Treppe in Paaren

Aus der Praxis gemeldet („Layout compact: 52 px + 33 px je **Zeilenpaar**,
zweispaltig"). Nachgemessen, Zeile für Zeile:

```
1→96  2→96  3→124  4→124  5→154  6→154  7→184  8→184  9→214   (px, Messraster)
```

Die Gerade durch die geraden Anzahlen (67 px + 14,7 px je Zeile) ist auf genau
diesen exakt und auf **jeder ungeraden** ein halbes Paar zu klein — neun Zeilen
kamen mit 199 px statt 214 px. Die Variante trägt jetzt `columns: 2`, und
`measureWidget()` rundet die Zeilenzahl vor der Multiplikation auf eine volle
Spaltenzeile auf (`paddedItems()`): `ceil(9/2) × 2 = 10 → 214 px`. Die
Zuschläge je Zeilenform bleiben je Eintrag — für eine gemischte Liste ist das
eine Näherung, und die Antwort sagt das.

### Teil-Lauf mit `--write`

Ein voller Lauf braucht knapp eine Stunde (jeder Punkt steigt von 800 px ab, die
Liste wird je Layout **und** je Zeilendarstellung gemessen, alles zweimal). 29
Typen neu zu messen, um einen zu korrigieren, ist nicht der Weg — und `--only`
schrieb bisher gar nichts, hatte also keine Stelle für sein Ergebnis.
`--only list --write` mischt die gemessenen Typen in die committete Datei ein;
alles andere behält seine Zahlen. Ein Typ, der von `notMeasurable` in `minimum`
wandert (oder zurück), verliert dabei den anderen Eintrag — sonst läse
`aura_measure` die Begründung statt der Zahl.

### Linearität wird geprüft

Der Kommentar am Messstand behauptete, vier Messpunkte würden „eine Zeile
auffangen, die gar nicht linear ist". Geprüft hat das nichts, und
`energiebilanz` lief mitten hindurch: 1→224, 2→288, 4→306 px, weil die Balken in
die Karte **eingepasst** und nicht gestapelt werden. Die Gerade durch 1 und 4
meldete 27,3 px je Balken — falsch an jedem Punkt außer diesen beiden.

`line()` gibt jetzt `offLinePx` zurück (die größte Abweichung der inneren Punkte
von der Gerade), und über `LINEAR_TOL` (drei Messzeilen) fliegt der Typ aus dem
gezählten Modell und behält seine gemessene **Mindesthöhe**. Eine Zahl, die für
eine Konfiguration stimmt, ist besser als eine Steigung, die für jede Anzahl
außer zwei falsch ist. Was die Mindesthöhe nicht abdeckt, steht in `MIN_NOTES`
und wird von `aura_measure` unter „Nicht eingerechnet" ausgegeben.

### Die „+N weitere"-Zeile steckt jetzt in der Zahl

Sie war eine Fußnote („nicht in der Zahl, eine Zeile Reserve geben") — also ein
Rechenauftrag an den Aufrufer, und aus der Praxis gemeldet war die Empfehlung
zweimal genau eine Zeile zu klein. Wo `maxRows` greift und `showMore` nicht aus
ist, wird sie als **ganze** Inhaltszeile eingerechnet (Obergrenze: der Fuß ist
eine Textzeile, kein Bedienelement) — bei einer Höhenempfehlung ist eine Zeile
zu großzügig die harmlose Richtung. `shape.plainPerItemPx` ist dafür die Zeile
des Layouts **ohne** Optionszuschläge: der Fuß zeichnet keine zweite Zeile und
keinen Zeitstempel.

### Ein Faktor je Layout, nicht ein Faktor für alle

Aus der Praxis gemeldet: `entries[].showLastChange` sei ±0, „der Zeitstempel steht
in derselben Zeile" — gegen gemessene +13,7 px. Beides stimmt, an
unterschiedlichen Layouts. Nachgemessen, acht Zeilen, gleiche Breite:

| Layout    | Aufschlag je Zeile |
| --------- | ------------------ |
| `default` | +13,5 px           |
| `card`    | +21,5 px           |
| `compact` | +6,0 px            |
| `minimal` | **±0**             |

Die Pille des `minimal`-Layouts setzt den Zeitstempel in die Zeile, die sie schon
hat. Die Metrik trug **einen** Wert und rechnete ihn überall — in drei von vier
Layouts falsch, und im gemeldeten Fall 13,7 px je Zeile für eine Zeile, die
nichts zeichnet. (An der Breite hängt es nicht: bei 200, 320, 480 und 800 px
kommen dieselben 13,5 px heraus.)

Ein Modifier mit `perVariant: true` wird deshalb **je Variante** gegen deren
eigene Zeile gemessen und landet unter `counted.<type>.variants.<v>.modifiers`;
`rowShape()` nimmt die Variante, wo sie den Schlüssel führt, sonst den
typweiten Wert. Nur die drei Zeilen-Faktoren (`subDps`, die zwei
Zeitstempel-Formen) tragen das Flag — die Kopfzeilen-Faktoren sitzen über den
Zeilen und sind in jedem Layout gleich, und jeder zusätzliche kostet vier
Abstiege.

### Zwei Punkte aus derselben Meldung, die schon stimmten

**Trennzeilen** („17 pauschal" gegen „21 für die erste, 29 für jede weitere"):
gemessen sind es zwei Zeilenformen, und die Zahlen treffen sich genau. Die nackte
Linie (`divider`) ist 17 px hoch, die **mit Überschrift** (`dividerHeading`,
`dividerLabel` gesetzt) 29 px — und eine Trennzeile ganz oben ist 8 px niedriger,
also 21 px. Das ist genau die gemeldete Beobachtung; die 17 px sind der Wert der
Form **ohne** Überschrift. Wichtig dabei: die Überschrift ist `dividerLabel`,
`name` wird nicht gelesen — eine Trennzeile, die ihren Text in `name` trägt, ist
für Aura und für die Messung die nackte Linie.

**Raum je Zeile** (`showRoom`, gemeldet 58–62 px statt 38 px): nicht messbar. Die
Zeile holt ihre Räume über `getObjectViewDirect('enum', 'enum.rooms.')`, und die
Raum-Aufzählungen gibt es hinter dem Messstand nicht — der Messstand darf keine
ioBroker-Instanz brauchen. Steht als „nicht eingerechnet" in der Antwort, mit der
gemeldeten Größenordnung.

### Die Darstellung steht jetzt immer in der Antwort

Aus der Praxis gemeldet als Tabelle „aura_measure gegen real": jede Zeile war um
**genau** den Korrekturbetrag daneben (14 px Chrome, 4,8 px je Zeile) — die
Schriftskalierung und der Innenabstand des Dashboards waren nicht angekommen.
Von der Antwort aus war das nicht zu sehen, weil sie bei den Messwerten schwieg.
Zwei Änderungen:

- `aura_measure` nennt die verwendete Darstellung **immer**, auch wenn sie der
  Messgrundlage entspricht — mit dem Zusatz, dass alle Zahlen falsch sind, wenn
  das nicht zu den Einstellungen des Dashboards passt.
- Der Popup-Zweig hat sie ersatzlos verloren (`canvas = { enabled: false, grid }`),
  ein Popup wurde also grundsätzlich bei Skalierung 1 und 16 px gemessen.

**Eine Zeile ist nicht eine Form.** Aus der Praxis gemeldet: dieselbe Liste mit
und ohne `subDps`, in `layout: "compact"` und in `"card"`, ergab exakt dieselbe
Zahl — 66 px + 33 px je Zeile für alles. Eine Rolladen-Liste stand damit auf der
gemeldeten „Mindesthöhe" und scrollte. Der Messstand misst deshalb zusätzlich:

| Form                     | gemessen                           |
| ------------------------ | ---------------------------------- |
| `layout: "card"`         | 75 px + 64,7 px je Zeile           |
| `layout: "compact"`      | 67 px + 14,7 px je Zeile           |
| `layout: "minimal"`      | 75 px + 32,7 px je Zeile           |
| `entries[].subDps`       | +15,3 px je Zeile                  |
| Titel **und** Icon aus   | −34 px Basis                       |
| nur `showTitle: false`   | ±0 (das Icon hält die Zeile offen) |
| `groupSwitch`, `showSum` | ±0 (sitzen in der Kopfzeile)       |

`variants` sind vollständige Neumessungen (ein Layout zeichnet die Zeile anders),
`modifiers` sind Deltas, jeweils einzeln gegen die Standardform gemessen und von
`rowShape()` addiert. Welcher Eintrag greift, entscheidet ein `when` im JSON
(`{path, equals|not|nonEmpty}` bzw. `{all:[…]}`), ausgewertet gegen die Optionen
des Widgets — `entries[].subDps` heißt „irgendein Eintrag hat welche". Ein
Modifier kann per `notForVariants` für ein Layout ausgenommen werden (`minimal`
zeichnet eine Zeile als Pille und ignoriert `subDps`).

**Was gar nicht in der Zahl stand.** Aus der Praxis gemeldet: eine dynamische
Liste mit `showEntryLastChange: true` hängt unter jede Zeile eine Zeitangabe
(gemessen **+13,7 px**) — bei zwölf Einträgen 164 px, die in der Messung fehlten.
Die Option gibt es in zwei Formen, und sie brauchen unterschiedliche Arithmetik:

| Form                       | Widget           | gerechnet           |
| -------------------------- | ---------------- | ------------------- |
| `entries[].showLastChange` | statische Liste  | je betroffene Zeile |
| `showEntryLastChange`      | dynamische Liste | jede Zeile          |

Gemessen wird beides an derselben Darstellung: die dynamische Liste lässt sich
nicht messen (ihre Zeilen entstehen zur Laufzeit), und die statische liest den
listenweiten Schalter nicht — also treibt der Messstand die Zeile per Eintrag und
schreibt die Zahl für beide Regeln. Dasselbe Rendering, dieselbe Höhe.

Damit die listenweite Regel nicht auf der statischen Liste greift (dort tut der
Schalter nichts), tragen Modifier jetzt ein `notForTypes` — dieselbe Mechanik wie
`notForVariants` für Layouts. Ohne das rechnete dieselbe Konfiguration 12 × 13,7 px
für eine Zeile, die das Widget nie zeichnet; der eigene Test hat es gefunden.

**„Irgendein Eintrag" ist aber keine Zeilenzahl.** Aus der Praxis gemeldet: genau
dieses `when` machte aus dem Delta einen Aufschlag auf die **Zeilenhöhe** des
Widgets, also mal aller Zeilen. Eine Liste mit zwölf Einträgen, von denen vier
eine zweite Zeile haben, kam 123 px zu groß heraus — und die Antwort verriet es
selbst: „12 × 48.3 px/Zeile — zweite Zeile je Eintrag (subDps)".

`isPerRowWhen()` erkennt eine Bedingung, die von einer **Zeile** spricht
(`when.path` beginnt mit `entries[].`, bei `all` alle Klauseln). Deren Delta
wandert nicht in `perItemPx`, sondern wird von `perRowSurcharge()` über die
Zeilen gezählt, die es wirklich betrifft — Trennzeilen (die zeichnen keine zweite
Zeile) und alles unterhalb von `maxRows` fallen dabei heraus. Die Antwort
rechnet es getrennt vor:

```
66 px + 12 × 33 px/Zeile + 61.2 px Zeilen mit Zusatz (4 × zweite Zeile je Eintrag
(subDps) +15.3 px/Zeile) + 90 px Darstellung (9 × Rollladen +10 px/Zeile)
```

Warum es so lange stand: wo **jede** Zeile eine zweite hat, sind beide Rechnungen
identisch — und genau so war der Modifier gemessen und getestet. Die vier
gemeldeten Fälle (12/4, 12/1, 5/2, 7/7) stehen jetzt als Testfälle in
`tools/tests/mcp.mjs`, der 7/7-Fall ausdrücklich mit dem Hinweis, dass er den
Fehler nicht zeigt.

**Und eine Zeile ist nicht eine Darstellung.** Derselbe Befund eine Ebene tiefer,
aus der Praxis gemeldet: `aura_measure` meldete „44 px Luft" für eine Liste, die
scrollt. Gemessen war die Wert-Zeile (33 px) — die Liste bestand aus
Fensterkontakten, und ein Kontakt-Chip macht die Zeile 37 px hoch. Elf Zeilen à
4 px sind genau die gemeldete Luft.

Der Messstand misst darum jede `displayType`-Darstellung einzeln, als Delta auf
die Standardzeile **desselben** Layouts (`counted.list.rowTypes`, je Variante
`counted.list.variants.<layout>.rowTypes`):

| `displayType`          | default | card | compact |
| ---------------------- | ------- | ---- | ------- |
| `value`, `time`        | ±0      | ±0   | ±0      |
| `slider`               | ±0      | +22  | ±0      |
| `switch`               | +2      | +12  | +1      |
| `states`, `contact`    | +4      | +4   | +2      |
| `buttons`              | +6,7    | +6,3 | +3      |
| `stepper`, `momentary` | +8      | +8   | +4      |
| `shutter`, `input`     | +10     | +10  | +5      |
| `select`               | +14     | +14  | +7      |
| `datepicker`           | +16     | +16  | +8      |

`rowTypeSurcharge()` rechnet das **je Zeile** dazu, nicht je Widget: vier Werte
und vier Kontakte sind weder acht Wert- noch acht Kontaktzeilen. Welche
Darstellung eine Zeile hat, entscheidet dieselbe Regel wie im Frontend
(`utils/listDisplayDefaults.ts`) — der eigene `displayType` des Eintrags, sonst
der listenweite Block `options.entryDisplay`, sonst `auto`. Damit ist auch eine
gedeckelte `autolist` rechenbar: ihre Zeilen entstehen erst zur Laufzeit, aber
jede startet aus `entryDisplay`.

`layout: "minimal"` bekommt keine Darstellungs-Zuschläge: die Pille zeichnet die
Darstellungen selbst, ein an der Standardzeile gemessener Zuschlag wäre dort
erfunden. Und `auto` steht bewusst bei ±0 — es folgt der Rolle des Datenpunkts,
gemessen ist die Wert-Zeile; das sagt `notIncluded` auch.

**Die Trennzeile war doppelt falsch.** Aus der Praxis gemeldet: unter jeder
Messung stand „Nicht eingerechnet: … Trennzeilen (entries[].divider)" — während
`itemCount()` jede Trennzeile als vollwertige Zeile mitzählte. Beide Hälften
falsch, und zwar gegenläufig: der Satz las sich als „pro Trennzeile Platz
draufschlagen", genau das wurde getan, obendrauf auf eine Zahl, die schon zu groß
war.

Eine Trennzeile ist eine **Zeilenform**, keine Ausnahme — sie steht darum in
derselben Tabelle wie die Darstellungen (`rowTypes.divider`) und wird pro Zeile
gezählt. Gemessen (17 px hoch, gegen die Zeile, die sie ersetzt):

| Layout  | Trennzeile   |
| ------- | ------------ |
| default | −16 px       |
| card    | −41,3 px     |
| compact | **+16,7 px** |
| minimal | −9,3 px      |

`compact` ist das interessante Vorzeichen: dort teilen sich zwei Inhaltszeilen
eine Rasterzeile, eine Trennzeile läuft aber über die volle Breite **und** bricht
den zweispaltigen Fluss — sie kostet mehr als die halbe Zeile, die sie ersetzt.
Weil dieser Anteil von der Anordnung abhängt, steht der Mittelwert-Vorbehalt in
`notIncluded`.

Der Messstand kann eine Trennzeile nicht wie eine Darstellung messen: eine Liste
aus lauter Trennzeilen zeigt den Leerzustand, und zwei aufeinanderfolgende werden
als leerer Abschnitt verworfen. `dividerDelta()` misst deshalb bei **gleicher
Zeilenzahl** einmal mit und einmal ohne Trenner (`listWithDividers` setzt sie
strikt zwischen Inhaltszeilen) und teilt die Differenz durch die Zahl der
Trenner, die wirklich gebaut wurden. Der erste Anlauf tat das nicht: ein
führender Trenner wurde beim Rendern verworfen, geteilt wurde trotzdem durch vier
— und aus −16 px wurden −20,5 px.

**Eine gemessene Höhe gilt nur für die Darstellung, in der sie gemessen wurde.**
Aus der Praxis gemeldet, mit 17 Listen über sechs Tabs nachgemessen: jede Liste
war falsch — unter drei Zeilen zu groß, darüber zu klein, und der Fehler wuchs
mit jeder Zeile. Ursache waren nicht die Zuschläge (die stimmten fast alle),
sondern die beiden Grundwerte. Das Dashboard läuft mit `widgetPadding` 8 und
`fontScale` 1.3, gemessen war bei 16 und 1:

|                | gemessen | auf dem Dashboard |
| -------------- | -------- | ----------------- |
| Karte (Chrome) | 66 px    | 52 px             |
| Grundzeile     | 33 px    | 37,8 px           |

Das sind 14 px zu viel einmal je Liste und 4,8 px zu wenig **je Zeile** — bei
drei Zeilen heben sie sich auf, deshalb sah es lange nach Zufallstreffern aus. Bei
zwölf Zeilen fehlten 50 px, und die Empfehlung „nimm h=15" scrollte weiter, weil
sie mit demselben zu kleinen Modell gerechnet war.

Beide Einstellungen sind Drei-Ebenen-Schlüssel wie das Raster und kommen aus
derselben Auflösung (`effectiveSettings` in `canvas.js`, jetzt auch `fontScale`
und `widgetPadding`; `designCanvas` gibt sie als `presentation` mit):

- **Innenabstand** ist reine Arithmetik: er steht zweimal im Chrome jeder Karte.
  Über den ganzen Bereich 0…40 px nachgemessen ist das Chrome der Liste
  `35 px + 2 × Innenabstand`, auf den Pixel. `paddingDelta()` rechnet
  `2 × (Abstand − 16)` auf jede Basis und auf jede Mindesthöhe — außer bei den
  Typen, die der Rahmen randlos zeichnet (`NO_PAD_TYPES`, WidgetFrames `isNoPad`).
- **Schriftskalierung** ist keine Arithmetik, sie wird gemessen. Der Messstand
  fährt darum jeden Punkt **zweimal**: bei 1 und bei 1.3 (`SCALE_HIGH`). Aus der
  Differenz wird `fontScalePx` — was ein Schritt der Skalierung in Pixeln wert
  ist, je Basis und je Zeile.

Der zweite Messpunkt sagt auch, **welche Art Zeile** eine Darstellung zeichnet, und
das ist der eigentliche Gewinn: eine Zeile ist entweder Text oder ein Bedienelement.

| Darstellung | bei 1       | bei 1.3      | Art                        |
| ----------- | ----------- | ------------ | -------------------------- |
| `contact`   | 37 px (+4)  | 41,8 px (+4) | Text — der Zuschlag bleibt |
| `momentary` | 41 px (+8)  | 45,8 px (+8) | Text                       |
| `switch`    | 35 px (+2)  | 37,8 px (±0) | Element, 35 px hoch        |
| `shutter`   | 43 px (+10) | 43 px (+5,3) | Element, 43 px hoch        |

Ein Kontakt-Chip ist eine Textzeile mit etwas Polsterung: seine +4 px sind bei
jeder Skalierung +4 px. Eine Rollladen-Zeile ist ein Bedienelement von festen
43 px: ihr Zuschlag schrumpft, während der Text wächst, und ist weg, sobald der
Text höher ist. `rowKind()` im Messstand unterscheidet die beiden daran, ob der
Zuschlag zwischen den zwei Messungen **kleiner** wurde, und schreibt beide Fälle
in dieselbe Formel, die `rowTypePx()` in `measure.js` auswertet:

```
Zuschlag(f) = max(perItemPx + (fontScalePx − Zeilensteigung) × (f − 1), addPx)
```

An beiden gemessenen Skalierungen ist das exakt; dazwischen und darüber ist es
eine Interpolation, und `$meta.caveats` sagt das. Fehlen die Felder (eine ältere
Metrikdatei), ist die Formel genau `perItemPx` — also das, was vorher galt.

Die Antwort nennt die Darstellung, für die sie gerechnet hat, im Kopf — sonst
sehen die Zahlen aus, als kämen sie direkt aus der Messung, und auf diesem
Dashboard taten sie das nicht. `aura_dashboard` nennt sie ebenfalls, gleich neben
dem Raster.

**Symbole & Bedienelemente** (`controlScale`, Drei-Ebenen-Schlüssel, leer = folgt
`fontScale`) skalieren Icons, Tasten, Schalter, Chips und Regler. Gemessen wird
mit beiden Faktoren gemeinsam; `presentation.controlScale` wird nur durchgereicht.
Weicht er von `fontScale` ab, sagt `aura_measure` das im Kopf — die Höhen von
Widgets, deren Höhe an einem Bedienelement hängt, sind dann nicht exakt.

**Und die Trennzeile hatte nie eine Überschrift.** Beim Nachrechnen des Befunds
blieben je Trenner rund 9 px offen. Der Messstand setzte `name` auf seine Trenner
— `SectionBreak` liest aber `dividerLabel`. Gemessen war also immer die nackte
Linie (17 px: Polsterung um ein Haarlinien-`<span>`), während Dashboards die
Überschrift benutzen; die kostet eine Textzeile mehr und liegt damit nahe an
einer vollen Inhaltszeile. Es sind zwei Zeilenformen, und sie stehen jetzt beide
in `rowTypes` (`divider`, `dividerHeading`); `rowDisplayType()` entscheidet am
`dividerLabel` des Eintrags, welche gilt. Eine Metrikdatei ohne die neue Form
fällt über `FALLBACK_ROW_TYPE` auf die nackte Linie zurück, statt die Trennzeile
als volle Zeile zu zählen.

Die gemessenen **Nullen** bleiben im Ergebnis stehen („±0"): dass der
Gruppenschalter nichts kostet, ist eine Antwort — sein Fehlen liest sich wie
Vergessen. Und weil nicht alles gemessen ist, nennt die Antwort im Fuß
ausdrücklich, was **nicht** drinsteckt (`counted.<type>.notIncluded`: Filterzeile,
Raum-Überschriften, Umbrüche, mehr als ein `subDp`) und dass mehrere
Faktoren zusammen addiert werden — eine Näherung, keine Messung dieser
Kombination.

Wo keine Zahl herauskommt, trennt die Antwort zwei Dinge, die vorher im selben
Feld standen und deshalb beide wie ein Befund klangen:

- **eine Rückfrage** (`unknown`) — `autolist` weiß seine Zeilenzahl erst zur
  Laufzeit; mit `items=16` rechnet es mit der `list`-Messung weiter
- **keine Messung für den Typ** (`unmeasured`) — die Zeile beginnt mit „nicht
  gemessen (<typ>: …)", und der Fuß sagt einmal, dass das **kein Befund** ist

Das war ein echter Fehlbefund, zweimal gemeldet: eine funktionierende
`energiebilanz` **mit** Balken bekam „braucht konfigurierte Balken — ohne sie
rendert das Widget nichts", und derselbe Satz traf den Donut daneben. Der Satz
gehört dem Typ, hier liest nichts das Widget — aber an der Stelle, an der sonst
„ZU KLEIN" steht, liest man ihn als Urteil über die eigene Kachel. Die Gründe im
Generator (`SKIP` in `measure-widget-metrics.mjs`) sagen darum jetzt durchweg,
**warum es keine Zahl gibt**, und fordern nichts mehr ein. Bei der
`energiebilanz` nennen sie beide Stile („Höhe folgt der Konfiguration — Balken
oder Ringe, Einträge, Legende"), weil derselbe Typ mit `chartStyle: 'donut'` ein
Ring ist und keine Balkenreihe.

`npm run metrics:check` braucht einen laufenden Dev-Server und ist deshalb
bewusst **nicht** Teil von `npm test`.

## Und der Blick aufs Ergebnis?

Ein Screenshot im Adapter hieße Playwright plus Browser im Adapter-Paket; das ist
nicht vertretbar. Zwei Ersatzwege gibt es trotzdem:

**Der Link.** `aura_measure` liefert bei einem Tab dessen URL mit (`tabUrl` in
`tools.js`, Hash-Route `#/view/<layout>/s/<section>/tab/<tab>`), damit der Nutzer
in einer Sekunde sieht, was keine Prüfung sagen kann.

**Die Messung aus dem Browser.** `aura_rendered` — das Frontend kennt sein
eigenes Layout und meldet es.

Aus der Praxis gemeldet (eine Sitzung, in der 28 Listen vermessen wurden): jede
Zahl, die am Ende stimmte, kam aus dem echten DOM über den Browser, keine aus dem
Server. Die Tabelle hinter `aura_measure` ist außerdem eine Momentaufnahme — sie
veraltet mit jedem CSS-Commit, und nichts sagt es. Der Weg jetzt:

1. `src-vis/utils/renderReport.ts` misst nach dem Rendern jedes Grid-Item des
   **aktiven** Tabs: Renderhöhe, Inhaltshöhe (Renderhöhe plus das, was in einem
   Scroller verschwindet), ob überhaupt etwas scrollt und ob die Karte ihre Höhe
   vom Raster bekommt oder mit dem Inhalt wächst (`autoBox`). Die Widgets tragen
   dafür `data-aura-widget` / `-type` / `-rows`, der Tab-Container
   `data-aura-tab-id`. Auch eine Karte mit 0 px wird gemeldet — vorher fiel sie
   heraus, und eine Gruppe, deren Kinder an einem gestoppten Adapter hängen,
   verschwand kommentarlos aus der Antwort (zwölf Widgets im Tab, elf in der
   Tabelle). Dazu kommt `hidden`: die Ids, die eine Bedingung mit „Reflow“ ganz
   aus dem Raster nimmt.
2. 1,2 s nach der letzten Änderung, und nur wenn sich etwas geändert hat, geht das
   per `sendTo('renderReport')` an den Adapter — derselbe Weg wie die Ladezeiten.
   Nur aus dem echten Frontend (`viewTabs`), nie aus dem Editor: dessen Vorschau
   ist schmaler als das Dashboard und würde Höhen melden, die niemand sieht.
   Im Screenshot-Modus schweigt es ganz.
3. `main.js` mischt den Bericht je Tab-Id in `aura.0.info.rendered`
   (`renderReportEntry` / `mergeRenderReport` in `auraConfig.js`, 40 Tabs, ältester
   fliegt zuerst). Gemischt wird im Adapter und nicht im Browser: mehrere Clients
   melden, und ein Client, der selbst mischte, würde die Tabs der anderen
   überschreiben.
4. `aura_rendered` liest das zurück und druckt beide Spalten: **gerendert** (die
   Kartenhöhe) und **Inhalt**. Jedes Widget, das der Tab hat, bekommt eine Zeile —
   auch die, die nichts zeichnen; dort steht `RENDERT NICHT` samt Grund
   (`notDrawnReason`: Bedingung mit Reflow, Fill-Tab-Overlay, oder gar nichts
   gezeichnet). `aura_measure` sagt am Ende seiner Antwort, ob es für diesen Tab
   eine echte Messung gibt.
5. Neben dem Scrollen misst `edgeInside` (renderReport.ts), ob sichtbarer Inhalt über die
   innere Kante der Karte (Höhe minus Innenabstand) ragt (`edgePx`) oder außerhalb der Karte
   bzw. unter einem `overflow: hidden`-Kasten liegt (`cutPx`). Ein mittig gesetzter Block, der
   zu hoch ist, scrollt nicht und stand früher als „nichts abgeschnitten“ da. Absolut
   positionierte Ebenen (Status-Badges, Editor-Overlays), Scrollflächen-Inneres und
   verschachtelte Widgets zählen nicht; unter 4 px ist es Zeilenabstand, kein Befund.
6. Jeder Bericht trägt `frontend: { version, build, checks }` (`RENDER_CHECKS` in
   renderReport.ts, Build-Zeit aus `define.__AURA_BUILD__` in vite.config.ts). Die
   package-Version bleibt zwischen Releases gleich, ein Browser mit altem Bundle lädt
   deshalb nicht von selbst neu. Misst eine Oberfläche ohne Randprüfung (`checks` < 2),
   sagt `aura_rendered` das je Tab und schreibt statt „nichts abgeschnitten“ nur „nichts
   scrollt“; liegt die Schätzung über der Karte, gilt dort die Schätzung.

### Der Tab, den niemand offen hat

Genau das war die Lücke: aus der Praxis gemeldet, dass `aura_rendered` das beste
Werkzeug hier ist (es fand zwei Fehler, die `aura_measure` nicht finden konnte) —
aber nur Tabs messen konnte, die jemand offen hatte. Direkt nach dem Neuanlegen,
wenn die Prüfung am nötigsten ist, gab es keine Messung; die Sitzung öffnete den
Tab schließlich selbst über die öffentliche Adresse im Browser, sonst hätte sie
den Nutzer bitten müssen.

`probe: true` (mit `tab`) schließt sie:

1. `aura_rendered` schreibt `{tabId, ts, width}` nach `aura.0.info.renderProbe`
   (`requestRenderProbe` in `auraConfig.js`). `width` ist die Rasterbreite des
   Zielgeräts: Parameter `width`, sonst Hilfslinien-Breite minus angedocktes Menü
   (`designCanvas().usableWidth`), ohne Hilfslinien fehlt sie.
2. Jedes lebende Frontend hört auf diesen Datenpunkt
   (`src-vis/components/layout/RenderProbe.tsx`) und zeichnet den verlangten Tab
   in einen Container, der bei `left: -20000px` parkt — **nicht** `display: none`
   (dann hätte der Inhalt keine Höhe) und nicht `visibility: hidden`. Breite: die
   verlangte `width`, sonst die eigene Rasterbreite des Browsers (früher immer
   diese — ein Notebook mit 1920 px meldete „nichts abgeschnitten“ für einen Tab,
   der auf dem 1280-px-Tablet sieben Karten abschnitt). Gerendert wird der normale `Dashboard`, also messen Probe
   und Wirklichkeit dasselbe; der Bericht kommt aus Dashboards eigenem Effekt und
   trägt `probe: true`.
3. Der Tab, den dieser Browser gerade **zeigt**, wird nicht geprobt: er meldet sich
   selbst. Ausnahme `fill` (unten) — den ungünstigsten Fall zeigt der Bildschirm
   nicht. Dann liegen zwei Elemente mit derselben `data-aura-tab-id` im DOM;
   Dashboard misst jeweils das, das (nicht) im Probe-Container liegt.
4. `aura_rendered` pollt `info.rendered` (bis 12 s, `AURA_PROBE_WAIT_MS`) und
   antwortet mit der frischen Messung — oder sagt, dass kein Browser geantwortet
   hat (dann muss das Dashboard irgendwo offen sein, auf welchem Tab ist egal).

**Popup-Probe.** Popup-Ansichten werden nur gezeichnet, solange eine offen ist —
`aura_rendered` mit `tab=<Popup-Name oder -Id>` probt sie deshalb immer
(`probe` wird gesetzt). Die Anfrage trägt `popup: true` und optional `dp` (der
Haupt-Datenpunkt für `{{dp}}`-Platzhalter, sonst bleiben solche Widgets leer),
keine Breite. `RenderProbe` → `PopupProbe` zeichnet den echten `TabEmbedBody`
in einen Container mit `width: max-content` — also in der entworfenen Breite der
Ansicht, wie der Dialog sie ohne schmaleren Bildschirm bekommt. Titelleiste und
Rand des Dialogs gehören nicht dazu. Gemessen wird über
`measureRenderedWidgets(root, 'popup')` an den Zellen (`data-aura-popup-widget`,
`data-aura-widget-type/-rows`, `data-aura-auto-box` für Auto-Höhen-Zellen);
`PopupProbeReport` schickt den Bericht nach 1,5 s und 3,5 s unter der View-Id mit
`popup: true`. Kamera/iframe sind auch hier leere Kästen (`PopupWidgetCell`).

Zwei Typen zeichnet eine Probe absichtlich nicht (`utils/probeContext.tsx`,
`PROBE_SKIP_TYPES`, ersetzt in `WidgetFrame`): **Kamera** und **iframe**. Eine
Kamera startet beim Mounten einen Stream und schreibt beim Unmounten mit
Wake-Up-Datenpunkt wieder `SLEEP` — eine Messung würde also eine Kamera
ausschalten, die jemand anders gerade ansieht. Beide füllen ohnehin jede Höhe,
ihre Höhe **ist** der Kasten. Die Antwort sagt das mit dazu.

Der Bericht trägt `gridWidth` (gemessene Rasterbreite) und je Widget `clipX`:
die Zahl der Text-Elemente, die waagerecht abgeschnitten sind (`scrollWidth >
clientWidth` bei `overflow: hidden/clip` oder `text-overflow: ellipsis`). Die
Höhenprüfung sieht einen auf „Küche Lic…“ gekürzten Titel nicht — dort scrollt
nichts. `aura_rendered` nennt beides.

**Füll-Probe (`fill: true`, setzt `probe`).** „Nichts abgeschnitten“ gilt bei
Widgets mit Laufzeit-Zeilen nur für die Einträge, die gerade da sind. Mit `fill`
zeichnet die Probe den ungünstigsten Fall: `ProbeFillContext`
(`utils/probeContext.tsx`) → die Statusübersicht ersetzt ihre Einträge durch
`maxRows + 1` (damit „+N weitere“ erscheint) mit langem Namen
(`PROBE_FILL_NAME`, ein Namensmuster wird dabei ignoriert) und markiert ihre
Wurzel mit `data-aura-probe-filled`. Der Bericht trägt `fill: true` und je
gefülltem Widget `filled: N`. Ohne `maxRows` gibt es keinen ungünstigsten Fall —
das Widget behält seine echten Zeilen. Derzeit füllt nur die Statusübersicht.

**Reserve und Toleranz.** Je Widget meldet der Browser `reservePx`: der kleinste
freie Platz eines Scrollbereichs der Karte (aus den Kindern gemessen, nicht aus
`scrollHeight`, das nie kleiner als der Kasten ist), negativ wo abgeschnitten;
waagerechte Streifen (`overflow-x: auto`) zählen nicht. `scrolls` gilt ab
**1 px** Überlauf — vorher erst ab 2 px, und 168 px Inhalt in 167 px Fläche
(sichtbarer Scrollbalken) hieß „nichts abgeschnitten“. Bei Laufzeit-Typen
(`RUNTIME_HEIGHT_TYPES`) ohne Füllung sagt die Zeile **MOMENTAUFNAHME**, und
`estimateVerdict` hält die Schätzung dort nicht gegen die Messung.

**Statusübersicht `card`.** `aura_measure` rechnet das Kartenraster
(`statusCardGrid` in `measure.js`): Spalten aus Rasterbreite und
`cardMinWidth` (`repeat(auto-fill, minmax(min(cardMinWidth, 100%), 1fr))`),
Kartenreihen = ⌈maxRows / Spalten⌉, jede Reihe so hoch wie ihre höchste Kachel.
Die Kachelhöhe hängt an den Namenszeilen; geplant wird mit zwei, die Zahlen für
eine und drei stehen daneben, dazu ≈ Zeichen je Namenszeile. Passen die Reihen
nicht in die Höhe, kommt eine WARNUNG mit dem passenden `maxRows`; ohne
`maxRows` sagt die Antwort, wie viele Kacheln in `h` passen. Die Teile misst
`measure-widget-metrics.mjs` am DOM (`statusCardTiles`, Klassen
`aura-status-tile` / `aura-status-tile-name`) →
`counted.statusoverview.variants.card.tiles`. `minimal` bleibt ohne Höhe
(`WRAPPING_LAYOUTS`): die Pillen brechen nach Textbreite um.

**„+N weitere“.** Gemessen als `counted.<typ>.moreRow` (`statusFooter`,
Klasse `aura-status-more`; 20 px), nur bei Typen, die die Zeile zeichnen
(`MORE_ROW_TYPES`: autolist, statusoverview — die JSON-Tabelle kappt, zeichnet
aber keine). Wo keine Messung vorliegt (autolist), zählt sie weiter als ganze
Zeile (Obergrenze).

Eine `autolist` mit Filtern und leeren `entries` füllt das Frontend beim ersten
Rendern sofort (nicht erst nach `syncIntervalMin`); `aura_validate` sagt das als
Warnung dazu.

`npm run test:render-probe` prüft das im Browser: Container off-screen und
ausgelayoutet, die Widgets des verlangten Tabs mit echten Höhen, die zu kurze
Liste scrollt, die Kamera ist ein leerer Kasten, der sichtbare Tab bleibt
einmal gemountet, und die Probe baut sich wieder ab.

### Wann die Schätzung überhaupt widerlegt ist

`estimateVerdict` in `measure.js` entscheidet das, und beide Antworten benutzen
dieselbe Funktion (`aura_rendered` für die Zeile, `aura_measure` für seinen
Schlusssatz). Sie existiert wegen der Fälle, in denen sie **nein** sagt: der
naheliegende Vergleich — gemessene Höhe gegen Mindestbedarf — trifft auf jede
Kachel zu, die mehr Platz bekommen hat, als sie braucht. Ein Tab ohne einen
einzigen Überlauf produzierte damit 61 Meldungen. Ein Binärsensor mit `h=5` und
„100 px zu wenig“ ist kein Befund, sondern Absicht.

| Zustand der Karte                      | Was `Inhalt` bedeutet    | Was verglichen wird                                                          |
| -------------------------------------- | ------------------------ | ---------------------------------------------------------------------------- |
| scrollt                                | der echte Bedarf         | Bedarf gegen Schätzung, beide Richtungen                                     |
| `autoBox` (wächst mit dem Inhalt)      | der echte Bedarf         | Bedarf gegen Schätzung, beide Richtungen                                     |
| feste Rasterhöhe, nichts abgeschnitten | nur die Karte → `≤ … px` | nur „Schätzung über der Karte, die trotzdem nichts kappt“                    |
| Höhenklasse `fills`                    | —                        | gar nichts — außer die Karte übertrifft die Mindesthöhe und scrollt trotzdem |

Die dritte Zeile ist der Kern: eine Karte mit Reserve verrät nicht, wie viel von
ihr leer ist. Der Browser sieht keinen Bedarf unterhalb der eigenen Höhe, also
behauptet die Antwort auch keinen.

Geprüft wird die Messung selbst gegen das echte DOM: `npm run test:render-report`
(braucht wie die anderen DOM-Tests einen laufenden Dev-Server) rendert eine Liste,
die passt, und eine, die überläuft, vergleicht `px` mit der Rasterarithmetik und
prüft die beiden Regeln, an denen die Auswertung hängt: eine Karte mit 0 px steht
trotzdem in der Messung, und `autoBox` unterscheidet die Rasterkachel von der
Karte, die im Mobil-Stapel mit ihrem Inhalt wächst.
`window.__auraShot.rendered()` gibt dieselbe Messung im Browser aus.

## Fünf Höhenklassen statt einem „nicht gemessen"

Aus derselben Meldung: `aura_measure` meldete für drei völlig verschiedene Fälle
dasselbe. Ein Player, der jede Höhe annimmt; eine Liste, die auf die Zeile genau
gerechnet werden muss; eine Autolist, deren Zeilen es noch gar nicht gibt. Ohne
den Unterschied wurde der Player dreimal in der Höhe verändert (h=11 → 9 → 7), um
eine Zahl zu finden, die er nie gebraucht hätte.

Jede Zeile der Antwort trägt jetzt ihre Klasse (`measure.js`, `heightClass`):

| Klasse     | heißt                                                             | Beispiele                        |
| ---------- | ----------------------------------------------------------------- | -------------------------------- |
| `fills`    | füllt die Karte, über der Mindesthöhe ist `h` frei                 | mediaplayer, echart, value, map  |
| `content`  | feste Inhaltshöhe — zu wenig heißt Scrollbalken                    | list, jsontable, weather         |
| `runtime`  | Zeilen entstehen erst zur Laufzeit, planbar nur mit `maxRows`      | autolist, timer, calendar        |
| `children` | die Höhe kommt von den Kindern                                     | group, devicecard, panels, universal, mirror |
| `source`   | Inhalt kommt von außen (Instanz, freies HTML) und **kann** überlaufen | evcc, aircontrol, html        |

Ein Test hält die Liste vollständig: jeder Typ im Schema muss einer Klasse
zugeordnet sein.

**Warum die fünfte.** `fills` war der Auffangbehälter: alles, was weder gezählt
noch Laufzeitliste noch Gruppe war, bekam es — samt dem Satz „überlaufen kann
nichts“. Aus der Praxis gemeldet am Wetter-Widget, das keines davon ist: `h=7`,
vier Vorhersagetage, Inhalt 191 px in einer 188 px hohen Karte — es scrollt. Eine
Klasse, die Überlauf ausschließt, ist schlimmer als keine, weil sie die Prüfung
verhindert, die es gefunden hätte. `fills` wird daher nur noch behauptet, wo es
**gemessen** ist (der Typ hat eine `minimum`-Messung, also einen abgelaufenen
Walk-Down, und zentriert oder skaliert darüber) oder wo der Kasten selbst der
Inhalt ist (Kamera, Bild, iframe, Karte, Canvas). Alles andere ist `source`.

Zwei Sonderfälle stehen jetzt in der Messtabelle statt im Code:

- `counted.<typ>.freeLayouts` — Layouts eines gezählten Typs, deren Höhe **nicht**
  an der Anzahl hängt: `weather` in „compact“/„minimal“ zeichnet nur das aktuelle
  Wetter in einer Zeile (gemessen identisch bei zwei und bei sechs Tagen), die
  Statusübersicht in „count“ nur die Zahl. Ohne das erbten sie die Gerade des
  Standard-Layouts — 92 px + 17 px je Tag für ein Widget mit einer Zeile.
- `counted.<typ>.voids` — Optionen, die die Höhe nicht um ein Delta verschieben,
  sondern die **Typografie ersetzen**, mit der gemessen wurde (`tempFontSize`,
  `options.fontScale`, `forecastRowGap`). Ein Widget, das eine davon setzt, behält
  die Zahl als Größenordnung; das Urteil ist dann aber `nicht beurteilbar`
  (Zeile: „NICHT BEURTEILBAR (in der Standarddarstellung … px Luft)“ plus ACHTUNG),
  nie „passt“ oder „zu klein“. Genau der gemeldete Fall: „passt (28 px Luft)“ für
  ein Widget, dessen Inhalt 191 px braucht — und auch mit ACHTUNG dahinter wurde
  das erste Wort gelesen.

## Zwei Typen, die jetzt gemessen sind

`weather` und `statusoverview` standen in `SKIP` („Inhalt kommt aus einer
Wetter-Instanz“, „Zeilen entstehen erst zur Laufzeit“) — und beide sind aus der
Praxis als Fehlauskunft gemeldet worden. Der Messstand kann sie jetzt
(`tools/schema/measure-widget-metrics.mjs`):

- **weather**: die Vorhersage wird über `page.route` aus einer festen Antwort
  bedient (über das echte open-meteo hingen die Zeilenhöhen am Netz und am
  Wetter). Gemessen: 88 px + 16 px je Vorhersagetag, Layout „card“ und „effects“ genauso;
  `forecastDays` liest `itemCount` direkt aus den Optionen (Standard 5), also
  braucht niemand `items=N`.
- **statusoverview**: seine Zeilen kommen aus der Datenpunkt-Erkennung, nicht aus
  den Optionen. Der Messstand sät zwölf Fensterkontakte über `mockObjectView`
  (einmal — `ensureDatapointCache` hält sein Ergebnis fünf Minuten) und variiert
  die Zeilenzahl über **`maxRows`**, also genau so, wie ein Dashboard dieses
  Widget planbar macht. Gemessen: 98 px + 24 px/Zeile (Standard, eine Kategorie),
  58 px + 24 px/Zeile in „compact“. Die „+N weitere“-Zeile rechnet `aura_measure`
  selbst dazu, deshalb messen die Proben mit `showMore: false`.

Beide tragen ihre Einschränkungen in `notIncluded` — bei der Statusübersicht vor
allem: gemessen mit Zeilen **einer** Kategorie (im Layout „default“ bringt jede
weitere Kategorie eine Überschriftszeile mit), und die Layouts „card“/„minimal“
ordnen nach Breite.

## Eine Option, die in einer Mindesthöhe fehlte

Eine Mindesthöhe ist **eine** Messung des Typs in seiner Standardkonfiguration.
Für einen Typ mit `counted`-Zeilen gibt es `modifiers`, für einen Typ ohne gab es
gar nichts: der Schieberegler mit `showScale` zeichnet eine zweite Zeile unter
die Spur, und `aura_measure` antwortete jedem Regler mit den 64 px des nackten.

Dafür gibt es jetzt `minimum.<type>.modifiers` — dieselbe Idee wie bei den
gezählten Typen, nur ohne Zeilenanteil:

```json
"slider": {
  "minPx": 64,
  "modifiers": [
    { "key": "showScale", "label": "Skala unter der Spur (showScale)",
      "when": { "path": "showScale", "equals": true }, "basePx": 16 }
  ]
}
```

Gemessen wird als **Delta**, nicht als zweite absolute Zahl — so addiert es sich
sowohl auf die Zahl des Typs als auch auf eine Layout-Variante
(`minimum.<type>.variants.<layout>`, der gerahmte Header). `usablePx` wächst
mit, wo es eine gibt: die Zeile wird in beiden Fällen gezeichnet. Trägt die
Option eine eigene Steigung über die Schriftskalierung, steht sie als
`fontScalePx.basePx` daneben; unter 1 px über die gemessene Spanne ist sie
Messrauschen und fällt weg (beim Schieberegler der Fall).

Neue Option dieser Art: Eintrag in `MIN_MODIFIERS` in
`tools/schema/measure-widget-metrics.mjs` (`when` für `aura_measure`, `options`
für die Probe), dann `node tools/schema/measure-widget-metrics.mjs --only <typ>
--write`. `minimumFor()` in `lib/mcp/measure.js` wertet das `when` aus und nennt
den Zuschlag in der Begründung — sonst sähe die größere Zahl aus wie die
Standardmessung. Der Satz „Die Mindesthöhen gelten für die Standardkonfiguration
des Typs" entfällt für Widgets, bei denen ein Modifier gegriffen hat.

## Mehrere Widgets, ein Schreibvorgang

Aus der Praxis gemeldet: ~45 Einzelschreibvorgänge für einen Umbau, jeder mit
eigener Sicherung. Schlimmer als die Menge war die Reihenfolge — `w-rl-og` auf
h=18 wurde abgelehnt, bis vorher `w-rl-draussen` verschoben war, obwohl der
**Endzustand** sauber war. Die Prüfung sieht bei Einzelschreibvorgängen immer nur
einen Zwischenstand, und der überlappt.

`aura_update_widgets` nimmt eine Liste `[{widgetId, patch, defId?, replace?}]`:

- Der Dashboard-Baum wird **einmal** gelesen (`loadModel`), alle Patches werden
  darauf angewandt, und erst der Endzustand wird geprüft.
- `baselineWidgets` ist der Stand **vor** dem Batch — sonst sähe jede Überlappung,
  die der Batch erzeugt, wie eine alte aus und käme als Warnung durch.
- Eine Sicherung, ein Schreibvorgang je berührtem Speicher (Tabs, Popups,
  Gruppen dürfen gemischt vorkommen).
- Zweimal dieselbe Widget-Id wird abgelehnt: sonst hinge das Ergebnis von der
  Reihenfolge im Array ab.
- `dryRun: true` prüft und meldet, schreibt nichts.

## `onlyLayouts`: im Schema und trotzdem wirkungslos

Aus der Praxis gemeldet: `showTitle` am `mediaplayer` wurde anstandslos
angenommen und vom Widget ignoriert. Kein Phantom im Sinne des Extraktors — im
Layout `custom` liest eine Titelzelle die Option sehr wohl (`CustomGridView`) —
aber in `default` und `compact` zeichnet der Player seine eigene Kopfzeile, und
der Editor bietet den Schalter dort gar nicht erst an.

Dafür gibt es jetzt `onlyLayouts` am Options-Eintrag
(`widget-schema-overlay.mjs` → `WIDGET_OPTION_NOTES`). Die Generierung hebt einen
so markierten Schlüssel **nicht** in den gemeinsamen Block (sonst wäre die
Einschränkung wieder weg), und `aura_validate` warnt, wenn das Widget auf einem
anderen Layout steht.

## Vorschläge, die als Eingabe funktionieren

Zwei Fehlermeldungen nannten Werte, die der Server selbst nicht annahm:

- Ein Popup wurde als „Popup Wohnzimmer" aufgelistet, akzeptiert wurde nur die
  Id. `findPopupView` nimmt jetzt auch das Präfix (und die Liste druckt den
  nackten Namen mit der Id daneben).
- Ein Tab wurde als „Layout / Bereich / Tab" aufgelistet, akzeptiert wurde nur der
  nackte Name. `findTab` nimmt jetzt den ganzen Pfad — und der ist zugleich die
  Auflösung, wenn ein Tabname mehrfach vorkommt.

Dazu die Tab-Liste in `aura_dashboard`: sie nennt je Tab „endet auf Zeile N (von
M)". Das ist `max(y+h)`, kostet nichts und ersetzt siebzehn `aura_measure`-Aufrufe
mit der Frage, welcher Tab unter die Hilfslinie läuft.

## Antwortgröße

Der Typblock war 62–77 % der Antwort von `aura_widget_schema` — und wurde bei
jedem Aufruf neu ausgegeben, vier Widget-Typen einzeln geholt also viermal
`CustomCell`. Drei Schalter dagegen:

- `options: ["entries","rowConditions"]` — nur diese Schlüssel (aus 40 KB werden
  unter 1 KB)
- `sharedTypes: false` — nennt die Typen mit ihrer Zeilenzahl statt sie
  auszugeben (`list`: 40 KB → 10 KB)
- `shape: false` — der „Aufbau eines Widgets"-Block nur beim ersten Aufruf

Dazu `aura_types` mit `names: ["WidgetCondition","CustomCell"]`: holt einen
benannten Typ **einmal**. Klammern und Groß-/Kleinschreibung werden verziehen
(`WidgetCondition[]`, `customcell`), ein Fehlgriff bekommt die naheliegenden
Namen genannt.

### Das eingebettete Bild

Aus der Praxis gemeldet: `aura_tab` auf einen ganz normalen Tab antwortete mit
**943 KB** — 918 KB davon eine einzige `groupDef` mit einem
`data:image/png;base64,…` als Hintergrund. Die zwölf Widgets, um die es ging,
waren 16 KB. Für einen MCP-Client ist der Tab damit nicht lesbar; die Antwort
musste in eine Datei umgeleitet und lokal gefiltert werden.

Ein Modell kann eine `data:`-URI nicht ansehen, nicht ändern und nicht prüfen —
sie muss nur unverändert überleben, und genau das tut ein Patch-Werkzeug
(`aura_update_widget`) ohne sie je zu sehen. `lib/mcp/slim.js` ersetzt daher jeden
String über 400 Zeichen durch seinen Kopf (48 Zeichen, damit `data:image/png;base64`
noch erkennbar ist) plus Marker mit Größe. Angewandt auf `aura_tab`, `aura_group`
und `aura_popup`; `images: "full"` liefert alles.

Der Marker ist absichtlich auffällig und maschinenlesbar: `parseJson` **verweigert**
jeden Payload, der ihn noch enthält (`findTrimMark`), denn zurückgeschrieben
würde er das Bild durch Markertext ersetzen und niemand könnte danach sagen, was
verloren ging. `aura_tab` kennt außerdem `groupDefs: "summary" | "none"` — die
Gruppen-Kinder als Zeile „N Kind(er): value, switch" statt vollständig, für den
Fall, dass der Tab nur als Stilvorlage gelesen wird.

### Der Payload, der zweimal durchging

„Erst validieren, dann schreiben" — beide Werkzeuge nahmen die Widgets nur inline,
ein Tab mit fünfzehn Widgets (~13 KB) ging also **zweimal** durch das Gespräch.
An der zweiten Kopie ist nichts neu; sie muss nur fehlerfrei reproduziert werden,
sonst schreibt man einen anderen Tab als den geprüften.

`aura_validate` behält daher, was es geprüft hat, und gibt ein kurzes Token
zurück (`keepValidated`, eine halbe Stunde, acht Payloads, nur im laufenden
Adapter). `validated: "v-…"` legt es in `runTool` in das Argument, das das jeweilige
Werkzeug liest (`applyValidated`) — `aura_add_widget`, `aura_write_tab`,
`aura_create_tab`, `aura_write_popup`, `aura_write_group`. Beides zusammen ist ein
Fehler, ein unbekanntes Token auch.

Dafür musste `widgets` aus `required` heraus (ein JSON-Schema kann kein
„eines von beiden"), und damit wurde eine Wache nötig: ohne Payload **und** ohne
Token liest `readWidgetList` eine leere Liste, und eine leere Liste heißt bei
`aura_write_tab` „lösche jedes Widget dieses Tabs". Ein vergessenes Argument darf
das nicht tun.

## Ein Rezept für die Zeilenregel

Aus der Praxis gemeldet: Sechzehn Modus-Regeln wurden von Hand geschrieben, weil
`rowConditions` mit `{{parent}}` nur in einer Notiz eines anderen Rezepts vorkam.
Was sechzehn Regeln durch eine ersetzt, verdient ein eigenes Beispiel — neu als
Rezept `zeilenregel`: eine Heizkörperliste, deren Zeilen ihre Betriebsart aus
`{{parent}}.CONTROL_MODE` lesen, mit den drei Platzhaltern (`{{parent}}`,
`{{dp}}`, `{{name}}`), der Reihenfolge der Regeln und dem Hinweis, dass eine
Bedingung am Eintrag selbst danach angewandt wird und die Zeilenregel schlägt.

**Nebenbefund derselben Meldung.** Die gemeldeten `#f59e0b`/`#94a3b8` kamen zum
Teil aus diesem File: die Rezepte schrieben selbst Hex-Werte, und ein Rezept ist
das, was ein Modell am zuverlässigsten übernimmt. Sie stehen jetzt als
`var(--accent-yellow)` und Co. da — außer den eCharts-Serienfarben, denn eCharts
zeichnet auf ein Canvas, wo `var()` nicht aufgelöst wird; das Rezept sagt das
dazu. Ein Test hält es fest: kein Widget eines Rezepts außer `echart` darf einen
Hex-Wert enthalten.

## Zeilen-Popup der JSON-Tabelle (#858)

Die JSON-Tabelle kennt `rowClickAction` wie die Listen, ohne `"auto"` (die Zeilen
haben keinen Datenpunkt). Die Felder der geklickten Zeile reisen als String-Optionen
`row_<feld>` / `rowtext_<feld>` am synthetischen Host-Widget mit (`useRowPopup`,
`vars`) — `buildPopupSubMap` nimmt jede String-Option des Auslösers in die
Platzhalter-Tabelle, deshalb brauchte das Popup selbst keinen Umbau. `popup-html`
ersetzt seit #858 `{{…}}` im statischen `html` (nicht im HTML aus einem Datenpunkt).
Ohne Rezept hätte kein Modell die Platzhalter gefunden: `json-protokoll-detail`.

## Union-Typen: `ClickAction`

Aus der Praxis gemeldet: `aura_widget_schema` **und** `aura_types` antworteten
beide `ClickAction = object`. Die 16 `kind`-Werte und ihre Felder waren nirgends
zu finden — wer `link-tab` oder `popup-view` brauchte, musste ein bestehendes
Widget aus einem anderen Tab lesen.

Zwei Ursachen, beide im Generator:

1. `typeAliasBody()` schnitt bei `[^;]+` am **ersten** Semikolon ab — und das
   steht im zweiten Feld des ersten Union-Mitglieds. Der `tsType` endete mitten
   in `{ kind: 'popup-thermostat'`. Jetzt wird das erste `;` auf Klammertiefe 0
   gesucht.
2. Eine Union aus Objektliteralen hatte keine Darstellung. `unionVariants()`
   erkennt sie jetzt an einem gemeinsamen Literal-Feld (`kind`) und schreibt
   `discriminator` + `variants` ins Schema; ein JSDoc über einem Mitglied wird
   dessen `description`. Nebenbei fiel `TimerTrigger` mit ab.

`renderNamedType()` (MCP) und `renderNamedType()` in `src-vis/utils/aiPrompt.ts`
(Editor-Prompt) geben das als `ClickAction = one of` mit einer Zeile je Variante
aus — beide Wege waren betroffen. `validate.js` wählt über den Discriminator das
richtige Mitglied und prüft dessen Felder: ein erfundenes `kind` ist jetzt ein
**Fehler** mit der Liste der echten Werte, ein Tippfehler bekommt den nächsten
Namen vorgeschlagen.

**Und die Frage dahinter.** Gesucht wurde „ein Knopf, der einen Datenpunkt
schreibt" — das gibt es in `ClickAction` nicht, und die Beschreibung der Option
behauptete genau das („Popup, Navigation, **Datenpunkt schreiben**, URL"). Der
Satz ist korrigiert, und `TYPE_NOTES.ClickAction` (neu im Overlay, für Sätze über
einen ganzen Typ) nennt jetzt vor der Variantenliste die Alternativen: `chips`
(`dp` + `value`), eine Listenzeile mit `displayType: "momentary"`/`"switch"`/
`"buttons"`/`"states"`, das `enum`-Widget, `httpRequest`. Eine falsche Beschreibung
kostet mehr als eine fehlende.

## Inline-Objekttypen: `contactAppearance`

Derselbe blinde Fleck eine Etage tiefer, ebenfalls aus der Praxis gemeldet:
`contactAppearance` stand als `object` im Schema, sonst nichts. Damit war nicht
zu sehen, dass eine Kontaktzeile ihre Beschriftungen mitbringt — für eine
Fußbodenheizung „heizt"/„zu" statt „Offen"/„Zu" blieb nur der Umweg über
`states`, eine andere Darstellung mit eigener Werteliste.

Ursache war der Feldleser, nicht der Typ. `interfaceFields()` arbeitet Zeile für
Zeile; bei

```ts
contactAppearance?: {
    closed?: { label?: string; color?: string; icon?: string };
    …
};
```

fing die Regex als Typ das einzelne `{` und übersprang den Rest — `normalizeType()`
sah einen abgeschnittenen Typ und meldete `object`. Jetzt gilt:

1. **Der Leser sammelt das ganze Literal.** Öffnet eine Feldzeile ein Objekt, wird
   bis zur schließenden Klammer weitergelesen (`//`-Kommentare vorher entfernt,
   max. 60 Zeilen, sonst der alte Weg — ein unbalanciertes Literal darf nicht das
   restliche Interface verschlucken).
2. **`normalizeType()` löst balancierte Literale auf**, `{ … }[]` als `array` mit
   `items`. Damit haben auch `CustomCell.entries` und `MessageDraft.actions` ihre
   Felder — vorher beide `object`.
3. **`inlineObjectFields()` hebt JSDoc je Feld heraus**, und zwar **vor** dem
   Split: ein Komma im Prosatext („default »Geschlossen«, green") ist ein
   Top-Level-Komma und riss das Feld auseinander, zu dem es gehörte — das Feld
   fiel danach lautlos aus dem Schema. Genau so wird ein dokumentiertes Literal
   als `object` dokumentiert.

Nebeneffekt, gewollt: die Form wird jetzt auch **geprüft**. `contactAppearance:
{ closed: { labl: 'zu' } }` ist ein Fehler mit Namensvorschlag statt einer
Einstellung, die nichts tut. `test/widget-schema.test.js` hält die drei Felder je
Zustand fest, damit die Form nicht wieder still verschwindet.

## Zeilen, die es noch nicht gibt

Aus der Praxis gemeldet: `statusoverview` und `autolist` ließen sich nicht
deckeln. Ihre Zeilen entstehen erst zur Laufzeit aus Raum, Gewerk und den
gefundenen Datenpunkten — die Höhe ist damit keine Konfigurationsgröße, und auf
einem Dashboard, das nicht scrollen soll, waren beide Widgets deshalb unbrauchbar.

Beide haben jetzt `maxRows` (0 = alle) und `showMore` (Vorgabe an). Gefiltert und
sortiert wird **vor** dem Schnitt, es bleiben also die Zeilen stehen, auf die es
ankommt; was wegfällt, sagt die Fußzeile „+N weitere" statt lautlos zu
verschwinden. Was weiterhin ALLE Zeilen zählt: die Zahl hinter dem Titel, die
Summen/Statistik der Liste und der Hinweis-Chip der Statusübersicht — ein Chip,
der nur die sichtbaren Alarme zählt, würde genau das verstecken, wofür er da ist.

Für `aura_measure` ist das der eigentliche Gewinn: `itemCount()` nimmt den Deckel
als Zeilenzahl (bei einer statischen Liste `min(entries, maxRows)`), das Widget
ist damit messbar. Ohne Deckel nennt die Antwort jetzt beide Wege — `items=N` für
diese eine Rechnung, `maxRows` als dauerhafte Antwort. Die Fußzeile selbst steckt
nicht in der gemessenen Zeilenhöhe; das steht als eigener Satz dabei, statt sie
mit einer geschätzten Pixelzahl hineinzurechnen.

## Farben: Token statt Hex

Aus der Praxis gemeldet: Ein ganzes Dashboard kam mit hart eingetragenen
Hex-Werten zurück (`#f59e0b`, `#94a3b8`), weil die Palette nirgends abfragbar
war. Die Schema-Beschreibungen nennen zwar `var(--accent-green)` und
`var(--text-secondary)`, aber welche Token es gibt und welche Werte sie in
_diesem_ Dashboard haben, stand nirgends. Ein fester Wert hält genau in dem
Theme, gegen das er geraten wurde — der Nutzer schaltet hell/dunkel.

`tools/schema/gen-theme-tokens.mjs` (`npm run theme-tokens`,
`theme-tokens:check`) bündelt `src-vis/themes/index.ts` mit esbuild und schreibt
`public/ai/aura-theme-tokens.json`: 14 Themes mit ihren Werten, 15 Basis-Token
und 41 Element-Token mit dem Basis-Token, den sie erben
(`ELEMENT_VAR_FALLBACKS`). Die Gruppenüberschriften („App", „Text", „Akzente",
„Switch / toggle" …) und die Notizen je Token kommen aus den Kommentaren der
beiden Interfaces — die Werte sind ausgeführt, nicht abgeschrieben, können also
nicht driften.

`lib/mcp/theme.js` liest dazu, was diese Installation ausgewählt hat
(`<ns>.config.theme`: `themeId`, `customVars`, und bei `followBrowser` das
Hell/Dunkel-Paar) und setzt beides zusammen:

- **`aura_dashboard`** trägt die Basis-Palette im Kopf mit — dort fängt jedes
  Gespräch an, und genau dort wurde die Farbe erfunden. Größen (`--widget-radius`,
  `--widget-shadow`) sind rausgefiltert, sie helfen bei einer Farbe nicht.
- **`aura_theme`** liefert alles, inklusive der Element-Token — und zwar in der
  Schreibweise, die **funktioniert** (`elements: false` kürzt auf die Basis).

**Die Vererbung, die es im CSS nicht gibt.** Aus dem laufenden Frontend mit einem
Probe-Element gemeldet: **keines** der Element-Token ist auf `:root` definiert.
`--light-on`, `--switch-bg`, `--switch-off-bg`, `--chip-active`, `--badge-ok`,
`--slider-fill` lösen alle zu `rgba(0,0,0,0)` auf, während die Basis-Palette
korrekt auflöst. Und das ist Absicht (`themes/index.ts`: optionale Overrides, sie
liegen nur in `customVars`, wenn der Nutzer sie setzt) — den Rückfall bringt
**jedes Widget in seinem eigenen Code** mit: `var(--switch-bg, var(--accent-green))`.

Eine Konfiguration bringt ihn nicht mit. `activeColor: "var(--light-on)"` ist
damit zur Rechenzeit ungültig und färbt **gar nichts**: gemeldet als Zeile von
Listen-Schaltern, die im Ein-Zustand dunkelgrau statt gelb aussahen (der
Aus-Zustand fiel nicht auf, dafür steht fest `var(--app-border)` im Code). Die
Ausgabe „ohne eigene Einstellung wie `--accent-green`" lud genau dazu ein.

Drei Änderungen, keine davon am CSS (die Token global zu definieren würde die
Standard-Optik ändern: `SwitchWidget` liest je Layout `var(--switch-bg, var(--accent))`
_oder_ `var(--accent-green)`):

1. `elementTokenIndex` in `theme.js` baut je Token die benutzbare Form. `aura_theme`
   druckt `var(--light-on, var(--accent-yellow)) = wie --accent-yellow` statt
   `var(--light-on)` — und sagt darüber, dass ein nacktes `var()` transparent ist.
2. `bareElementTokenFindings` in `validate.js` läuft über **jeden** String in den
   Optionen, beliebig tief (`activeColor`, eine Zeilenfarbe, `styleOverride`, ein
   Badge — die Feldnamen aufzuzählen hätte genau den gemeldeten Fall verpasst) und
   meldet `var(--x)` ohne Komma, sofern `--x` ein Element-Token ist, das niemand
   gesetzt hat. Mit Rückfall geschrieben: kein Befund. Vom Nutzer gesetzt (global
   **oder** je Layout/Bereich, `styledVars` in `themeCtx`): kein Befund.
3. `aura_review` prüft dasselbe im Gesundheitscheck — das ist die Antwort auf
   „warum ist mein Schalter grau" bei einem Dashboard, das schon steht.

**Die eine Stelle, an der die Regel fast nicht gegolten hätte.** Aus der Praxis
gemeldet: `var(--accent)` in `echartSeries[].color` — Diagramm dauerhaft leer.
eCharts zeichnet mit `renderer: 'canvas'`, und ein Canvas kennt kein CSS. Im
echten Browser gemessen:

| gesetzt                  | `ctx.fillStyle` danach |
| ------------------------ | ---------------------- |
| `var(--accent)`          | unverändert            |
| `var(--accent, #3b82f6)` | unverändert            |
| `currentColor`           | unverändert            |
| `#3b82f6`                | `#3b82f6`              |

Die Zuweisung wird verworfen — **auch mit Fallback** —, die Serie behält die
zuletzt gesetzte Farbe und ist auf dunklem Grund weg.

Der erste Anlauf verbot darum das Token im Diagramm: Schema-Hinweis, Ausnahme in
der Palette, Fehler in `aura_validate`. Das war die schlechtere Hälfte der
Lösung — zwei Farbregeln, und Diagramme, die dem Theme nicht folgen. Jetzt löst
das **Widget** den Wert auf, bevor er ans Canvas geht:

- `utils/cssColor.ts` — `resolveCssColor(value, computedStyle)`: `var(--x)`,
  `var(--x, fallback)` und `currentColor` (das ist `cs.color`) zu einem echten
  Wert; nicht auflösbar ⇒ `undefined`, damit der Aufrufer seine Palette nimmt
  statt dem Canvas eine Zeichenkette zu geben, die es wegwirft.
- `hooks/useResolvedColors.ts` liest über `getComputedStyle` **am Element des
  Widgets** — damit gelten Layout-/Bereichs-Design und das `styleOverride` der
  Kachel mit, und Ketten (`--x: var(--y)`) hat der Browser schon aufgelöst.
- `store/themeEpoch.ts` löst das Reihenfolgeproblem: React führt Effekte von
  innen nach außen aus, ein Widget liest also **vor** dem Effekt des
  `ThemeProvider` und würde beim Theme-Wechsel das alte Theme auflösen und nie
  wieder davon hören. Die beiden Schreiber (ThemeProvider global, App für das
  bereichsbezogene `<style>`) zählen darum nach dem Schreiben einen Zähler hoch,
  die Leser hängen daran.

Damit ist die Farbregel überall dieselbe, und `echartSeries[].color` folgt dem
Theme wie jede andere Farbe. Dasselbe gilt inzwischen für das, was das Diagramm
**selbst** zeichnet: Achsenbeschriftungen (`--text-secondary`), Achsenlinien
(`--app-border`), Gitterlinien (`--widget-border`), Legende und Gauge-Spur
(`--gauge-track`, ohne eigene Einstellung `--app-border`). Das waren feste
Grautöne (#888/#444/#333/#555) — im dunklen Theme unauffällig, im hellen falsch:
eine #333-Gitterlinie ist auf Weiß fast schwarz. Die Fallbacks sind die alten
Werte, damit ein fehlendes Token nichts verschlimmert. Geblieben ist von der Prüfung genau eine Frage:
**gibt es das Token überhaupt?** Ein unbekanntes löst sich zu nichts auf und die
Serie nimmt still die nächste Palettenfarbe — `tokenColorFindings()` sagt das als
**Warnung** (kein Fehler: das Diagramm zeichnet, und eigene Variablen aus
Admin → CSS/JS sieht die Prüfung nicht). `aura_review` meldet dasselbe als
`unknown-tokens`.

`tools/tests/echart-token-colors.mjs` prüft die Kette im Browser: Token kommt
aufgelöst an, folgt dem Theme (`#eab308` → `#ca8a04`), der `var()`-Fallback
greift, ein unbekanntes Token landet bei der Palette statt bei `var(…)`, ein
Hex-Wert bleibt unangetastet. Die Rezepte tragen jetzt durchweg Token — auch in
den Serien, wo der Test sie früher ausnahm.

Zwei Feinheiten, die die Antwort ehrlich halten: Bei `followBrowser` sind **zwei**
Themes im Spiel, das steht ausdrücklich da (`#111827 / #ffffff`) statt gemittelt
zu werden — und das Default-Theme wird **nicht** zusätzlich angehängt, wenn eines
ausgewählt ist, weil zwei Werte je Token sonst „kommt drauf an" behaupten, wo es
nur einen gibt. Vom Nutzer geänderte Token stehen mit `[angepasst]` da, denn sie
gewinnen über den Theme-Wert.

## Dieselben Rezepte im Editor

`tools/schema/gen-recipes.mjs` schreibt die Rezepte nach
`public/ai/aura-recipes.json` (`npm run recipes`, `npm run recipes:check`). Der
Prompt-Builder des Editors (`src-vis/utils/aiPrompt.ts`) importiert diese JSON und
legt bis zu zwei passende Beispiele in den Prompt — passend heißt: gebaut aus den
Typen, die der Nutzer angehakt hat, plus das Raum-Tab-Beispiel, wenn ein ganzer
Tab gewünscht ist. `lib/mcp/recipes.js` ist CommonJS-Adaptercode, das Frontend ein
ESM-Bundle; die Daten reisen deshalb als JSON statt als zweite handgepflegte
Kopie, die beim ersten korrigierten Rezept auseinanderliefe.

Dort stand außerdem die Regel **„Lass eine Option weg, statt sie zu raten"** —
als Schutz gegen erfundene Optionsnamen richtig, als Gestaltungsanweisung gelesen
aber genau die Aufforderung, alles auf Vorgabe zu lassen. Sie sagt jetzt, keinen
Optionsnamen zu erfinden, und daneben steht ein Abschnitt „Was ein gutes
AURA-Dashboard ausmacht".

## Zwölf Stellen, die man leicht falsch macht

**Eingebaute Popups.** Wird eine mitgelieferte Ansicht geändert, muss
`userEdited: true` gesetzt werden — sonst verwirft `ensureBuiltins()` die Änderung
beim nächsten Frontend-Start. Der Schreibpfad setzt das Flag bei **jeder**
Ansicht: bei eigenen ist es bedeutungslos, bei eingebauten rettet es die Arbeit.

**Der Rest des Popup-States.** `typeDefaults` und `deletedBuiltinIds` liegen im
selben State wie die Views. Der Schreibpfad liest die Hülle zurück und ersetzt nur
`views`, statt sie neu zu bauen.

**Bereich beim Tab-Anlegen.** Gibt es mehr als einen, wird nachgefragt statt
geraten — ein Tab im falschen Bereich fällt erst auf, wenn jemand ihn sucht. Das
gilt genauso für `aura_create_section` und das Ziel-Layout. Slugs werden wie im
Frontend eindeutig gemacht und transliteriert (`garten`, `garten-2`, `kueche`).

**Leere Hüllen.** Ein neues Layout bekommt einen Bereich und einen Tab, ein neuer
Bereich einen Tab — genau wie im Editor. Ein Bereich ohne Tabs hat nichts
anzuzeigen und keine `activeTabId`, auf die er zeigen könnte.

**Ein Schreibvorgang nach dem anderen.** Jeder Schreibpfad ist
Lesen-Ändern-Schreiben über zwei bis drei ioBroker-States. Zwei davon gleichzeitig
lasen dasselbe Dashboard, der zweite überschrieb den ersten — und weil jeder für
sich gegen seine eigene Grundlage gültig war, meldeten **beide** Erfolg. Ein
Assistent, der zwei Werkzeugaufrufe parallel absetzt (sie tun das), bekam gesagt,
er habe zwei Widgets angelegt, und hatte eines. `callTool` hängt Schreibvorgänge
deshalb pro Adapter-Instanz in eine Promise-Kette; Lesevorgänge laufen weiter
nebenher, sie können nichts verlieren. Ein abgelehnter Schreibvorgang blockiert
die Kette nicht (`previous.then(run, run)`).

**Mehrdeutigkeit wird gemeldet, nicht entschieden.** Zwei Fälle, beide durch die
Gleichstellung der Popups entstanden: eine Widget-Id, die es in mehreren Wirten
gibt (Ids _sollen_ eindeutig sein, sind es aber nicht garantiert — der Editor hat
seit #606 einen Dedupe für genau die Zwillinge, die das Kopieren erzeugte), und
ein Name, der Tab _und_ Popup-Ansicht bezeichnet. Beide Male wird abgelehnt und
gesagt, welche Orte in Frage kommen; die Id klärt es, weil sie über beide
Namensräume eindeutig ist. `aura_write_popup` legt aus demselben Grund keine
zweite Ansicht gleichen Namens mehr an.

**Duplizieren am selben Ort ist erlaubt.** Bei `aura_copy_node` gilt „liegt schon
dort" nur fürs Verschieben — „dupliziere mir diesen Tab" ist der häufigste
Kopierwunsch überhaupt und wurde vorher abgewiesen. Popup-Ansichten lassen sich
ebenfalls kopieren (verschieben nicht: es gibt kein übergeordnetes Element).

**Popups sind kein Sonderfall.** Ein Widget wohnt in einem Tab, in einer
Popup-Ansicht oder in einer Gruppen-Definition; `locateWidget` findet alle drei
und `writeHost` schreibt in den richtigen State zurück. Deshalb nehmen
`aura_add_widget`, `aura_update_widget`, `aura_copy_widget` und
`aura_delete{kind:"widget"}` eine Popup-Ansicht überall dort, wo sie einen Tab
nehmen — adressiert über ihren Namen. Vorher war die einzige Möglichkeit,
`aura_write_popup` mit der kompletten Widget-Liste aufzurufen: dieselbe
Alles-oder-nichts-Falle, die Gruppen hatten. Ein Gruppen-Kind wird auch ohne
`defId` gefunden; die Angabe bleibt erlaubt und ist schneller.

**Klick-Aktionen in Popups (#829).** Ein Widget in einer Popup-Ansicht führt sein
eigenes `options.clickAction` aus (Typ-Standards aus der Popup-Konfiguration
nicht — sonst öffnete jeder Dimmer im Dimmer-Popup dasselbe Popup erneut). Ein
Sprung (`link-tab`/`link-widget`/`link-external`) schließt den ganzen
Popup-Stapel, eine Popup-Aktion legt ein Popup obendrauf; ab Tiefe 3 ersetzt sie
den Inhalt des obersten (`MAX_POPUP_DEPTH`, `contexts/PopupLayerContext.ts`).
Die Beschreibung von `aura_write_popup` sagt das dem Modell.

**Verwaiste Gruppen-Definitionen werden eingesammelt.** Jedes Löschen von
Widgets oder Knoten ruft danach `pruneGroupDefs`: was kein Widget in Tab oder
Popup mehr referenziert, fliegt raus (`collectDefIds` folgt Verschachtelungen).
Das Frontend macht dasselbe vor jedem Speichern (`gcGroupDefs`) — ohne den
Aufruf hier sähe der Zustand nur dann aufgeräumt aus, wenn jemand den Editor
öffnet. Dieselbe Schutzregel wie dort: nie gegen eine leere Wirt-Menge sammeln,
sonst löscht ein halb geladener Zustand alles.

**`replace: true` behält die Id.** Ein Patch ohne `id` bekam vorher „Die id darf
sich nicht ändern (w-1 → undefined)" — ein Fehler über etwas, das der Aufrufer
nie gesagt hatte. Jetzt wird die Id des Ziels vorangestellt; wer eine _andere_
Id schickt, bekommt die Ablehnung weiterhin, denn ein stilles Umbenennen würde
jeden Verweis auf das Widget ins Leere zeigen lassen.

**Antwortlänge ist ein Werkzeug-Parameter.** `aura_widget_types` nimmt
`group=control|special|layout` (halbiert die Liste), `aura_widget_schema` nimmt
`brief=true` und lässt Beschreibungen und Feldkommentare weg (rund 60 % kürzer,
Namen, Typen, Pflichtfelder und Datenpunkt-Markierungen bleiben). Der Einstieg
in ein Gespräch sinkt damit von ~12.700 auf ~8.000 Token.

**Die Spaltenzahl ist eine Beobachtung, kein Gesetz.** Sie wird aus dem breitesten
vorhandenen Widget abgeleitet — das Frontend zieht das Raster ohnehin auf die
belegte Breite auf (`effectiveCols = max(cols, minCols)`). Auf einem dünn belegten
Dashboard schrumpft die Zahl mit jeder Verschiebung, und eine Ablehnung hätte
genau den Aufbau blockiert, für den dieser Server da ist. Zu breit ist deshalb
eine **Warnung**; Maße, die wirklich kaputt sind (negativ, gebrochen), bleiben Fehler.

**Eine Option eine Ebene zu hoch ist ein Fehler.** `conditions`, `badges`,
`clickAction` und die übrigen gemeinsamen Einstellungen leben unter `options`.
Direkt am Widget geschrieben liest AURA sie nirgends — der Schreibvorgang
„gelingt“, das Modell meldet Erfolg, und sichtbar passiert nichts. Deshalb wird
abgelehnt und der Ort genannt, statt nur zu warnen. Ein Schlüssel, den niemand
kennt, bleibt eine Warnung mit Vorschlag.

**Kopierte Knoten bekommen frische Ids.** `aura_copy_node` klont Widgets _und_
Gruppen-Definitionen rekursiv und biegt `widgetId`-Verweise innerhalb der Kopie
auf die Kopien um (Klick-Aktionen `popup-widget`/`link-widget` tragen sie in
beliebiger Tiefe) — dieselbe Zwei-Pass-Logik wie `src-vis/utils/widgetCopy.ts` im
Editor. Beim Verschieben bleibt alles, wie es ist; verliert ein Bereich dabei
seinen letzten Tab, bekommt er einen leeren neuen, weil ein Bereich ohne Tab
weder etwas anzeigt noch über die Oberfläche wieder zu füllen ist.

**Gruppen sind über ihr Widget ansprechbar.** `aura_group`, `aura_write_group` und
`aura_add_widget` nehmen `widgetId` statt `defId` — die Id kennt das Modell aus
`aura_tab`, die defId steckt eine Ebene tiefer in den Optionen. `aura_add_widget`
hängt damit ein einzelnes Kind an, statt über `aura_write_group` zwölf Kacheln
fehlerfrei zurückschreiben zu müssen, um eine dreizehnte zu ergänzen.

**Umsortieren verlangt die vollständige Reihenfolge.** `aura_reorder` nimmt keine
Teilliste entgegen: fehlt ein Eintrag, wird abgelehnt statt gelöscht. Ein Modell,
das nur „Klima nach vorn“ meint, aber nur diesen einen Namen schickt, würde sonst
den Rest des Bereichs entfernen. Namen, Slugs und Ids sind gleichwertig.

**Kopieren klont die Gruppen-Kinder mit.** Ein Gruppen-, Panels- oder Universal-Widget
verweist über `options.defId` auf seine Kinder in `config.group-defs`. Würde die
Kopie dieselbe `defId` behalten, änderte jede spätere Bearbeitung der Kopie auch
das Original. `aura_copy_widget` und `aura_insert_preset` vergeben deshalb neue Ids
für Widget **und** Definitionen, rekursiv. Beim Verschieben (`mode:"move"`) bleibt
die `defId` erhalten — es ist dasselbe Widget an einem anderen Ort.

**Ein Widget ändern verliert sonst Optionen.** `aura_update_widget` **merged**
statt zu ersetzen: `options` werden Schlüssel für Schlüssel zusammengeführt, ein
auf `null` gesetzter Schlüssel wird entfernt. Würde der Patch das Widget ersetzen,
wäre der wahrscheinlichste Fehler, dass das Modell eine Option vergisst, die es
gar nicht ändern wollte. `replace: true` schaltet das bewusst ab.

Die **id darf sich dabei nicht ändern** — sonst zeigen Verweise ins Leere.

**Umbenennen darf den Slug nicht anfassen.** Der Slug steht in URLs und in den
Navigations-Datenpunkten, die der Adapter veröffentlicht. Das Frontend lässt ihn
beim Umbenennen ebenfalls stehen; hier genauso, und die Antwort sagt es dazu.

**Löschen hat Untergrenzen.** Das letzte Layout und der einzige Bereich eines
Layouts bleiben; ein Bereich ohne Tabs bekommt einen neuen. Das Frontend lehnt
still ab — hier ist es ein Fehler, denn wer löschen wollte, sollte erfahren, dass
nichts passiert ist.

**Nicht jeder Navigationsknoten kann alles.** **Tab-Button** und
**Bereichsmenü-Eintrag** tragen `conditions`, `badges` und `badgeAggregate`
(Bedingungen am Bereich seit #907); ein Layout hat nichts davon.
`NODE_FIELDS` hält das je Art fest, und ein Feld, das die Art nicht kennt, wird
mit der Liste der erlaubten abgelehnt — sonst läge es gespeichert im Objekt und
würde stumm ignoriert.

**Umbenennen führt nicht durch die Hintertür.** `aura_update_node` nimmt `name`
nicht an. Täte es das, könnte die Stufe `write` die Stufe `rename` umgehen.

**Löschen auch nicht.** `aura_write_tab`, `aura_write_popup` und
`aura_write_group` bekommen die _komplette_ neue Liste — ein weggelassener
Eintrag ist damit gelöscht. Unterhalb von `delete` gab es also kein
Löschwerkzeug, aber sehr wohl einen Weg zu löschen, während der Server dem Modell
gerade gesagt hatte, Löschen sei nicht erlaubt (Issue #614). `removalGuard()`
vergleicht darum vor jedem dieser Schreibvorgänge die vorhandenen Widget-Ids mit
der neuen Liste und lehnt ab, was fehlt — dieselbe Regel, die `aura_reorder` von
Anfang an hat. Verglichen werden **Ids**, nicht Objekte: verschieben, umsortieren
und Optionen ändern bleiben gewöhnliche Schreibvorgänge. Einträge ohne Id lassen
sich nur zählen, eine sinkende Anzahl gilt darum ebenfalls als Entfernung — sonst
wäre das Löschen der Id der Weg daran vorbei. Die `groupDefs`, die ein
Tab-Schreibvorgang mitträgt, laufen durch dieselbe Prüfung
(`groupDefsRemovalGuard()`), sonst gingen Gruppen-Kinder still verloren.
`callTool` bekommt die Stufe dafür im `ctx` — die Prüfung am Endpunkt allein
reicht nicht, weil sie nur den Werkzeugnamen kennt. `aura_restore` bleibt bewusst
auf `write`: es ist ein Rückspulen des ganzen Standes mit eigenem Schnappschuss
davor, kein gezieltes Entfernen.

**Sichern allein reicht nicht.** Vor jeder Änderung wird gesichert — ohne Weg
zurück war das nur die halbe Absicherung. `aura_restore` legt zuerst einen
Schnappschuss des aktuellen Standes an, damit auch das Zurückspielen der falschen
Sicherung umkehrbar bleibt, und schreibt nur die States, die die Datei wirklich
enthält: eine ältere Sicherung kennt `popup-config` oder `widget-presets` noch
nicht, und `null` darüberzuschreiben machte aus der Rettung einen zweiten Unfall.
Umgekehrt muss der Schnappschuss jeden beschreibbaren State abdecken — kam ein
vierter dazu (die Vorlagen), war die angekündigte Sicherung sonst für genau die
Änderung wertlos, die sie begleitete. Der Dateiname wird
gegen ein Muster geprüft, bevor er an `readFile` geht.

**Sicherungen wachsen nicht mehr unbegrenzt.** Jede Sicherung ist eine volle
Kopie (2–3 MB), und `<ns>.backups` landet in jeder ioBroker-Sicherung. Gemeldet:
572 Dateien, 1,2 GB, BackItUp-Läufe, die den Host nachts einfrieren ließen. Seitdem:
gzip+base64 (`.json.gz`, wie Frontend und Config-Guard), Schreibvorgänge innerhalb
von 60 s teilen sich die Sicherung (nur solange die Datei noch existiert; der
Schnappschuss von `aura_restore` erzwingt eine eigene und beendet das Fenster),
und `pruneBackups` hält `mcpBackupKeep`/`mcpBackupDays` ein — nach jeder
Sicherung und beim Adapterstart, Altdateien `.json` eingeschlossen. Das Alterslimit
lässt die neuesten 5 stehen, damit eine lange unbenutzte Instanz einen Weg zurück
behält. `aura_restore` liest beide Formate.

**Popup- und Gruppen-Raster.** Beide haben ihr eigenes Raster, deshalb gilt dort
die Spaltengrenze des Dashboards **nicht** — sie wird für diese Werkzeuge
weggelassen.

## Vier weitere Stellen

**Bestehende Widgets dürfen nicht blockieren.** Ein Widget anzufügen prüft nur
das _neue_ Widget streng (`strictIndices`). Sonst würde ein einziges vor drei
Versionen angelegtes Widget mit einer inzwischen umbenannten Option jeden
Schreibvorgang in einem gewachsenen Dashboard verhindern. Überlappungen und
doppelte IDs werden weiterhin über den ganzen Tab geprüft — das sind
Eigenschaften des Ergebnisses, nicht eines einzelnen Widgets.

**Gruppen-Kinder liegen in `config.group-defs`**, nicht in `config.dashboard`.
`aura_tab` sammelt die referenzierten `defId`s rekursiv ein. Beim Schreiben gehen
die Definitionen **zuerst** raus: ein Widget, das auf eine schon vorhandene
`defId` zeigt, rendert korrekt — umgekehrt zeigt die Gruppe im Zeitfenster
dazwischen leer.

**Spaltenzahl.** Das laufende Dashboard leitet sie aus der Pixelbreite ab, die
kein Server kennt. `designColumns()` nimmt das größte `x + w` über alle Tabs: die
Breite, für die dieses Dashboard bereits entworfen ist.

**Zielbildschirm.** Die Hilfslinien im Editor (`guidelinesWidth/-Height`, im
`app-config`-State) sind die einzige Stelle, an der steht, wie groß das Dashboard
werden darf. `lib/mcp/canvas.js` rechnet sie in Spalten und Zeilen um — mit
derselben Formel wie das Frontend (`floor((Breite − gap) / (snapX + gap))`) und
denselben Rahmenhöhen wie `utils/guidelinesInset.ts` (Kopf 65, Tab-Leiste 44,
Bereichsleiste 48, Seitenmenü nach Breite). Raster und Hilfslinien sind pro Layout
**und** pro Bereich überschreibbar, deshalb hängt das Budget am Ziel-Tab, nicht an
den globalen Einstellungen. Genutzt von `aura_dashboard` (eine Zeile im Kopf, pro
Bereich nur wiederholt, wenn er anders liegt), `aura_measure` (nennt die Widgets,
die unter bzw. neben der Linie enden) und der Validierung (Warnung bei
`y + h > maxRows` und `x + w > maxCols`; die alte Breitenwarnung entfällt dann,
damit dasselbe Widget nicht zweimal gemeldet wird). Ohne gesetzte Hilfslinien sagt
die Antwort das ausdrücklich — die Höhe wurde vorher überhaupt nicht geprüft.
Warnung, kein Fehler: die Rahmenhöhen sind kalibrierte Schätzungen (das Frontend
misst sie selbst, der Adapter kann das nicht), und Scrollen darf eine Entscheidung
sein.

**Fluid-Raster (#413).** Mit `gridWidthMode: 'fluid'` (3-stufig wie das Raster)
behält das Frontend die Spaltenzahl und streckt die Spalten auf die Fensterbreite
(`src-vis/utils/gridColumns.ts`); `gridPos.x/w` sind dann Anteile der
Entwurfsbreite, Höhen bleiben in px. `designCanvas()` liefert `widthMode` und
`designCols`: bei `fluidDesignWidth > 0` die Spalten dieser Breite (das ist dann
`maxCols`), bei 0 (automatisch = belegte Breite des Bereichs) `null` — es gibt
keine rechte Kante, die Breitenwarnung gegen die Hilfslinie entfällt.
Mit `fluidPerTab: true` (nur bei automatischer Entwurfsbreite) zählt statt des
Bereichs die rechteste Kante jedes Tabs für sich (#1095); `designCanvas()` meldet
das als `perTab`, `renderWidthMode()` erklärt es.
`renderCanvas()`/`renderWidthMode()` sagen den Modus in jeder Antwort mit dazu,
auch ohne Hilfslinien; `aura_dashboard` markiert solche Bereiche mit
„[Breite: füllt das Fenster]". Der Editor zeigt weiterhin die feste
Entwurfsansicht. Senkrecht dazu `gridHeightMode` (nur zusammen mit `fluid`):
`scale` skaliert die Zeilenhöhe mit dem Breitenfaktor, `fill` streckt die Zeilen
jedes Tabs bis zum unteren Rand (nie stauchen, `fluidMaxScale` deckelt).
`designCanvas()` liefert `heightMode`, `renderWidthMode()` sagt, dass die
px-Höhen dann ein Minimum sind; das Zeilenbudget (`maxRows`) bleibt gültig, weil
`fill` nie staucht.

**Ein Tab für sich (#1147).** `gridFill` am Tab (`aura_update_node`, kind `tab`) schlägt
die Einstellungen des Bereichs: `true` = der eigene Inhalt ist 100 % der Breite und Höhe,
ohne `fluidMaxScale`; `false` = festes Raster; `null` = wie Bereich. `hostOf()` reicht den
Tab an `designCanvas()` durch, das `tabFill` meldet; `aura_dashboard` nennt den Wert am Tab.

**Zentriertes Raster (#1104).** `gridCenter: true` (3-stufig) setzt ein Raster, das
schmaler als das Fenster ist, im Frontend mittig statt links — das feste Raster auf
genau seine belegten Spalten, das fluid-Raster nur, wenn `fluidMaxScale` es deckelt.
Ein schmaleres Fenster scrollt wie bisher, der Editor bleibt links. An Spalten,
Entwurfsbreite und Messung ändert sich nichts; `effectiveSettings()` reicht den
Wert nur durch.

**Die Zeile, die ein Bereich nur vorläufig hat.** Aus der Praxis gemeldet: ein
Bereich mit **einem** Tab wurde auf „endet auf Zeile 42 von 42" gebaut — und jeder
Tab darin ging kaputt, sobald jemand einen zweiten anlegte. Die Tab-Leiste
erscheint erst ab zwei Tabs (`tabBarShowsOnOwn`), nimmt dann 44 px und damit genau
die letzte Zeile. Nachprüfen ließ sich das nicht einmal: mit einem Tab nennt die
Rahmen-Zeile gar keine Tab-Leiste. Betroffen waren dort vier weitere Bereiche.

`designCanvas` liefert deshalb `tabBarPending` (die Leiste fehlt **nur** wegen des
einzigen Tabs) und `maxRowsWithTabBar` — die Zahl, die auch danach noch gilt (bei
schon sichtbarer Leiste und bei einer Leiste unten identisch mit `maxRows`, also
bedenkenlos benutzbar). Gesagt wird es an drei Stellen: `renderCanvas` („die 42
Zeilen gelten nur, solange dieser Bereich GENAU EINEN Tab hat … auf Dauer mit 41
planen"), die Tab-Zeile in `aura_dashboard` („passt nur solange dieser Bereich
einen einzigen Tab hat") und der Schlussblock von `aura_measure`, der die Widgets
nennt, die in dieser einen Zeile enden.

**Der offene Editor.** Ein Editor-Fenster mit ungespeicherten Änderungen kann eine
MCP-Änderung beim nächsten Speichern überschreiben. Die Antwort jedes
Schreibwerkzeugs sagt das dazu.

## Web-Komponenten: was installiert ist

Der Typ `webcomponent` zeigt ein Custom Element, das ein Adapter mitbringt
(`common.webComponents`, Paket `@iobroker/web-components`). Welche Tags es gibt und
welche Schlüssel `wcSettings` nimmt, steht nicht im Widget-Schema, sondern in den
Manifesten der Adapter — ein Modell konnte also nur raten, und ein falscher Tag ist
ein leeres Widget, ein falscher Schlüssel fällt still weg.

`aura_web_components` (`lib/mcp/webComponents.js`) liest die Instanzen,
`getWebComponentFiles()` nennt die Manifest-Dateien, `readWebComponentManifests()`
liest sie aus der Dateiablage (`<adapter>.admin`) — kein Code einer Komponente läuft
dafür. Das Paket ist ESM, das Backend CommonJS: es wird einmal dynamisch importiert.
Je Komponente: Tag, Adapter, Name auf Englisch und in der Systemsprache,
Beschreibung, Größe in px und in Rasterzellen (dieselbe Rechnung wie der Dialog
„Neues Widget“, globales Raster) und jede Einstellung mit Werttyp, Label, Standard,
Auswahlwerten, min/max, `types`/`root` eines `objectId`-Felds und dem Adapter eines
`instance`-Felds. `tag` oder `adapter` grenzen die Liste ein.

Die Manifeste werden je Adapter und Version einmal gelesen; ein Update (neue
Version, andere Dateiliste) liest neu. Fehlt eine Datei (Upload läuft noch), wird
das Manifest weggelassen, gewarnt und beim nächsten Aufruf erneut gelesen.
`aura_validate` prüft `wcTag`/`wcSettings` nicht gegen die Manifeste — die
Werkzeugbeschreibung schickt das Modell deshalb hierher.

## Erreichbar auch für Clients, die nicht Claude Code sind

Claude Code spricht HTTP-MCP direkt; Claude Desktop startet nur lokale Prozesse
und braucht `mcp-remote` als Brücke. Die Brücke kam nicht durch, und der Grund
lag nicht im Endpunkt, sondern im statischen Handler: ein unbekannter Pfad **ohne
Dateiendung** bekommt `index.html` mit Status 200 (SPA-Fallback für React
Router). `mcp-remote` sucht vor dem Verbinden nach einem Autorisierungsserver,
bekam die Oberfläche und starb an `JSON.parse` — `Unexpected token '<'`. (#612)

Die abgefragten Pfade sind an einem echten `mcp-remote`-Lauf abgelesen, nicht
geraten:

```
405 auth GET  /mcp
404 ---- GET  /.well-known/oauth-protected-resource/mcp
404 ---- GET  /.well-known/oauth-protected-resource
404 ---- GET  /.well-known/oauth-authorization-server/mcp
404 ---- GET  /.well-known/oauth-authorization-server
404 ---- GET  /.well-known/openid-configuration/mcp
404 ---- GET  /mcp/.well-known/openid-configuration   <- unter dem Endpunkt!
405 auth GET  /mcp
200 auth POST /mcp
202 auth POST /mcp
```

Zwei Dinge, die man beim Lesen der Spezifikation nicht sieht:

|                                            |                                                                                                                                                      |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.well-known` steht auch **verschachtelt** | `/mcp/.well-known/openid-configuration` — ein Präfix-Vergleich auf `/.well-known/` fällt darauf herein, deshalb `pathname.includes('/.well-known/')` |
| Die Suche läuft **ohne** Authorization     | Die Sonden tragen keinen Header (`----`), also darf die Absage nicht hinter dem Token-Gate liegen                                                    |

`handleAuthDiscovery()` beantwortet das mit einem JSON-`404` — „hier ist kein
Autorisierungsserver". Der Client behält daraufhin die Zugangsdaten aus seiner
Konfiguration und verbindet sich. Bewusst kein echtes Metadaten-Dokument: es
gibt keinen Autorisierungsserver, auf den es zeigen könnte.

### Falscher Token ist 403, nicht 401

Ein `401` ist für jede Client-Bibliothek das Startsignal für OAuth: Discovery,
dann Client-Registrierung. Beides scheitert hier zwangsläufig, und der Nutzer
liest am Ende einen Stacktrace aus `mcp-remote` (`Invalid OAuth error response`)
statt „dein Token ist falsch". Mit `403` endet die Anfrage, und der Client gibt
Auras eigenen Text aus:

```
Connection error: StreamableHTTPError: Error POSTing to endpoint:
{"error":"Ungültiger Token — er stimmt nicht mit dem in der Adapter-Konfiguration überein."}
  code: 403
```

Ein **fehlender** Token bekommt weiter `401` mit `WWW-Authenticate: Bearer` —
dort muss der Client tatsächlich erst zum Authentifizieren aufgefordert werden.
Ohne `resource_metadata` im Challenge: das würde ihn zu einem Server schicken,
den es nicht gibt. `POST /register` wird ebenfalls mit `404` abgewiesen, sonst
endet genau dieser Fall wieder im Parse-Fehler von oben.

### Kein Kopier-Knopf am mehrzeiligen Feld

Die beiden Client-Blöcke tragen `copyToClipboard: true`, und der Knopf erscheint
trotzdem nicht. Der Grund steht in `@iobroker/json-config` 9.1.2,
`ConfigText.tsx`: der Knopf wird gebaut, für den mehrzeiligen Fall absolut
positioniert — und dann kehrt die Komponente über den `TextareaAutosize`-Zweig
zurück, ohne ihn zu platzieren. `copyToClipboard` wirkt nur im einzeiligen
Zweig, wo er als `endAdornment` hängt.

Einzeilig ausprobiert (der Wert behält seine Umbrüche, der Knopf gäbe also den
vollständigen Block heraus) — sieht als Konfigurationsfeld aber schlecht aus,
darum bleibt es mehrzeilig. Das Attribut bleibt bewusst stehen: sobald der
Multiline-Zweig upstream den Knopf platziert, ist er da, ohne dass hier etwas
passieren muss.

`type: "pattern"` rendert den Knopf bedingungslos und wäre der offensichtliche
Ausweg — ist aber einer: `getPatternAsync` schickt den Wert durch
`escapeString`, das in interpolierten Werten jedes `"` zu `\"` macht und
Backslashes verdoppelt. Der kopierte Block käme als `{
 \"mcpServers\": …`
an, also unbrauchbar. Nicht benutzen.

### CORS und die übrigen Methoden

`OPTIONS` wird **vor** dem Token-Gate beantwortet: ein Browser schickt den
Preflight ohne `Authorization`, ein `401` darauf würde die Frage abweisen, ob
der Header überhaupt gesendet werden darf. `DELETE` bekommt `204` — der
Transport ist zustandslos, aber ein Client, der sauber schließt, schickt es und
würde sonst einen Fehler protokollieren. `GET` bleibt `405`, jetzt mit `Allow`.

## Kein MCP-SDK

`httpEndpoint.js` spricht JSON-RPC 2.0 selbst. Das SDK hätte **95 Pakete / 24 MB**
(express, hono, jose, ajv, zod) in einen Adapter gezogen, der davon nichts
ausführt — für vier Methoden: `initialize`, `tools/list`, `tools/call`, `ping`.
Zusätzliche Laufzeit-Abhängigkeiten: **keine**. Im Adapter zu laufen heißt auch,
dass die ioBroker-Verbindung schon da ist — kein Socket-Client, keine
Zugangsdaten, kein Reconnect.

Das SDK bleibt devDependency: `npm run test:mcp` fährt den **echten** MCP-Client
über HTTP gegen den Endpunkt. Eine selbstgebaute Protokollschicht, die nur gegen
sich selbst getestet wird, beweist nichts.

## Tests

`npm run test:mcp` — über 400 Checks: die Validierungsregeln gegen das echte Schema, die
Config-Helfer, Token-Abweisung (fehlend, falsch, nicht konfiguriert), der
Handshake mit dem echten Client, die `instructions`, jedes Werkzeug, und die
Schreibpfade gegen ein Adapter-Doppel — inklusive der Zusicherung, dass ein
abgelehnter Schreibvorgang nichts hinterlässt und die Sicherung den Stand **vor**
der Änderung enthält. Dazu die Token-Erzeugung: 200 Durchläufe auf Form und
Wiederholungsfreiheit, und dass ein um ein Zeichen abweichender sowie ein
gekürzter Token abgewiesen werden.

Dazu die Rezepte: jedes Widget jedes Rezepts gegen das echte Schema (keine Fehler
**und** keine Warnungen), keine Datenpunkt-Id, die für eine echte durchgehen
könnte, eindeutige Ids, und über den echten Client, dass die Liste eine Liste
bleibt und ein unbekanntes `id` die vorhandenen nennt.

Und den Rückblick: jede Regel einzeln, mit dem Gegenbeispiel daneben (unter der
Schwelle wird nicht gemeldet, ein Widget mit Schwellen taucht nicht auf, ein
aggregiertes Balkendiagramm auch nicht), dass ein sauberer Tab **keine** Befunde
erfindet, und dass jeder Befund auf ein existierendes Rezept zeigt.

Die Punkte aus der letzten Rückmeldung haben jeder seinen Check: die fünf
Höhenklassen (jeder Typ im Schema fällt in genau eine, `aircontrol`/`html` sind
`source` und nicht „überlaufen kann nichts"), die entwertete Zahl bei gesetzter
Widget-Typografie, die gekappte Zeile eines Bereichs mit einem einzigen Tab, das
eingebettete Bild (943 KB → unter 20 KB, `images: "full"` wieder vollständig, ein
gekürzter Payload wird abgewiesen), die Token-Übergabe von `aura_validate` zum
Schreibwerkzeug samt der Wache gegen den vergessenen Payload, und der Probe-Render
(Anfrage geschrieben, Antwort abgewartet, „kein Browser hat geantwortet" als
eigene Auskunft). `AURA_PROBE_WAIT_MS` dreht die Wartezeit für den Test herunter.

Im Browser dazu `npm run test:render-probe` (braucht den Dev-Server) — der Teil,
den kein Unit-Test erreicht: dass ein off-screen geparkter Container überhaupt
ausgelayoutet wird, dass die Kamera darin ein leerer Kasten bleibt, und dass sich
die Probe wieder abbaut.

## Der Countdown: ein Widget mit eigenen Adapter-States

Der Countdown (#675) ist neben der Zeitschaltuhr der zweite Typ, dessen Logik
**im Adapter** läuft. Das Widget schreibt seine Konfiguration nach
`aura.0.countdowns.<key>.config`, der Adapter (`lib/countdowns.js`) führt den
Countdown, schreibt am Ende `targetDp` und meldet über `state`, `endTs`,
`remainingMs` und `durationMs` zurück. Das Frontend rechnet die Restzeit aus
`endTs` selbst; solange nichts endet, fließt kein Wert pro Sekunde über den
Socket. Nach einem Adapter-Neustart wird aus dem persistierten `endTs` neu
armiert, ein in der Zwischenzeit abgelaufener Countdown holt seine Endaktion nach.

Für ein Modell heißt das dreierlei. Erstens: `stateBaseId` **nicht** setzen —
das Widget vergibt den Schlüssel beim ersten Rendern, wie die Zeitschaltuhr.
Zweitens: Bedienung geht nicht über Widget-Optionen, sondern über den
`cmd`-State (`start`, `pause`, `resume`, `toggle`, `stop`, `end`, `+60`, `-60`,
`=300`; Zeiten in Sekunden oder `h:m:s`). Das ist derselbe Wortschatz wie bei
mytime, damit Skripte umziehen können. Drittens: `durationSec` ist der
Startwert, nicht der aktuelle Stand — die ±-Tasten und die Chips ändern die
laufende Einstellung im Adapter, ohne die Option anzufassen.

`publishRemaining` ist bewusst aus: sekündliche Writes von `remainingMs`
braucht nur ein Skript, und jeder History-Adapter würde sie mitschreiben.

Das Rezept `countdown` zeigt das Muster „für N Minuten einschalten“
(`valueOnStart` true, `valueOnEnd` false). `npm run test:countdowns` prüft die
Engine ohne js-controller, `npm run test:countdown-format` die Ziffern,
`npm run test:countdown-ui` das Widget gegen den Dev-Server.

## Kopfzeilen-Elemente: Werte ohne eigene Kachel

`options.headerItems` (#676) setzt Werte in die Kopfzeile eines Widgets: je
Element eine Quelle (`dp`, `widget`, `text`), ein Platz (`r1-left`, `r1-center`, `r1-right`,
`r2-left`, `r2-center`, `r2-right`) und `show` (`always`, `collapsed`,
`expanded`). Der Rahmen berechnet die Werte selbst, weil der Widget-Inhalt
eingeklappt gar nicht gemountet ist; Listen-Summen laufen deshalb über
`options.entries`, wie die `{list:*}`-Tokens der Marker.

Eingeklappt zeichnet der Rahmen die Kopfzeile. Aufgeklappt gehört die Titelzeile
dem Widget (Layout, Symbolfarbe, Bedienelement in derselben Zeile), deshalb setzt
das Widget die Plätze selbst ein: `HeaderSlotsInline` / `HeaderSlotsRow2` in
`HeaderGroup` (components/layout/HeaderSlotsContext). Die Titelzeile selbst ist ein
`TitleRow`: bei `titleAlign: "center"` drei Spalten (davor | Titel mit `r1-center`
links/rechts je `titleSide` | danach), die äußeren gleich breit, damit der Titel in der
Kartenmitte bleibt. „Unter dem Titel“ ist `r2-center`. `r1-left` öffnet die Zeile (im
einfachen Fall per `order: -1`, ohne das Markup des Widgets anzufassen). `options.iconPlace`
(`lead`/`beforeTitle`/`afterTitle`/`trail`) setzt das Symbol um, `options.titleRow: 2` den
Titel in Zeile 2 (TitleRow zeichnet dann beide Zeilen und meldet `t2`, `HeaderSlotsRow2`
tritt zurück; `aura_measure` rechnet den Zuschlag `headerRow2` per `when.any`); `TitleRow` liest es aus
dem Kontext, das Widget zeichnet das Symbol weiter selbst (Plan:
`C:\projects\tools\plans\kopfzeile-titel-symbol-platzierbar.md`). Ist Titel und Symbol aus, behalten
die Listen ihre Kopfzeile samt Trennlinie, solange Kopfzeilen-Elemente da sind. Eine Zeile, die kein Widget
zeichnet, holt der Rahmen nach: Zeile 1 als Überlagerung auf der Höhe des
gemessenen Titels (`.aura-widget-title`, sonst oben), Zeile 2 unter dem Inhalt. `npm run test:header-items-sweep` prüft alle
Typen × Layouts: jedes Element genau einmal, in der Karte, Zeile 2 direkt unter
Zeile 1. Neue Widgets mit Titelzeile bekommen dieselben drei Bausteine.

Höhe: der gemeinsame Zuschlag `headerRow2` (Bedingung
`headerItems[].slot startsWith "r2-"`, neuer Operator in `lib/mcp/measure.js`)
steht an jedem Typ in aura-widget-metrics.json.

Für ein Modell ist das der Ersatz für „zweite Kachel neben dem eingeklappten
Widget“. Das Rezept `eingeklappt-mit-wert` zeigt Summe, freien Datenpunkt und
Text. Eine belegte Zeile 2 macht die eingeklappte Karte eine Kopfzeile höher;
die gespeicherte Höhe bleibt die des aufgeklappten Widgets.
`npm run test:header-items-logic` prüft die Werte ohne Browser,
`npm run test:header-items` die Kopfzeile gegen den Dev-Server.

## Gerätekarte: geteilte Kinder (#743)

`devicecard` ist eine Gruppe, deren Kinder **geteilt** sind: alle Karten mit derselben
`options.defId` zeigen dieselbe Kinderliste aus `aura-group-defs`. Platzhalter in den
Kindern (`{{dp}}`, `{{parent}}`, `{{parent2}}`, `{{name}}`, die Objektnamen `{{dpname}}`,
`{{parentname}}`, `{{parent2name}}` … aus `common.name`, eigene String-Optionen der
Karte als `{{key}}`) werden pro Karte gegen deren `datapoint` aufgelöst.

| Fall | Was das Modell schreibt |
| --- | --- |
| Neuer Aufbau | Karte mit neuer `defId` + `groupDefs` |
| Weiteres gleiches Gerät | Karte mit **derselben** `defId`, anderem `datapoint`, **ohne** `groupDefs` |
| Aufbau ändern | `aura_write_group` auf die `defId` — wirkt auf alle Karten |

- Schema: `OPTION_INHERITS` im Overlay faltet die Gruppen-Optionen in `devicecard`
  ein — der Extraktor folgt dem Import von `GroupWidget` bewusst nicht.
- Rezept `geraetekarte` (`lib/mcp/recipes.js`) bringt als erstes Rezept `groupDefs` mit;
  `renderRecipe` gibt sie als eigenen Block aus, der Rezept-Test validiert die Kinder mit.
- Platzhalter-Datenpunkte überspringen `validate.js`/`dpFit.js` ohnehin (`TEMPLATE`).

## Statusübersicht: gemerkte Hinweise und Zeilen-Aktionen

Neue Optionen an `statusoverview` (alle aus `StatusOverviewOptions`, Beschreibung am Feld):

| Option | Wirkung |
| --- | --- |
| `latchBattery` / `latchUnreach` | Hinweis bleibt, bis er geschlossen wird — der Adapter führt die Liste |
| `trackBatteryChanges` | Nur Wechsel erfassen (ohne Merkliste): „Gewechselt“ auf jeder Batteriezeile, auch ohne Warnung → Verlaufseintrag `preventive` (#1018) |
| `latchRecheckDays` (7) | Nachkontrolle nach dem Schließen; neue Meldung ≥ 10 min danach öffnet wieder |
| `latchSnoozeDays` (2) | „Später“ |
| `latchAutoClose` | Schließt bei Spannungssprung (≥ 0,3 V und ≥ 25 %) bzw. Prozent (≥ 40 % und ≥ 30 Punkte) |
| `latchConfirm` (true) | „Gewechselt“/„Quittieren“ erst nach zweitem Tippen |
| `latchIgnore` | Zeilenaktion „Ignorieren“ (immer mit Rückfrage) — auch ohne Merkliste |
| `showIgnored` | Ignorierte gedämpft zeigen, mit „Aufnehmen“ (`unignore:`) |
| `rowActions: StatusRowAction[]` | Knöpfe am Zeilenende (default/compact/twoline), Platzhalter `{id} {device} {serial} {name} {room}` |
| `sinceCategories` (`['window']`) | „seit …“ auch für `battery` / `unreach` |
| `rowParts: StatusRowPart[]` | Reihenfolge, Seite und Sichtbarkeit der Zeilen-Bausteine (default/compact/table/twoline, #1003); im Layout `table` ist jede sichtbare Angabe eine ausgerichtete Spalte, in `twoline` heißen die Seiten Zeile 1 / Zeile 2 / rechts |
| `tableHeader: boolean` | Kopfzeile mit Spaltennamen im Layout `table` (Vorgabe an) |

Adapter-Seite (`lib/statusLatch.js`, Verdrahtung in `main.js` `_initStatusLatch`):

| State | Inhalt |
| --- | --- |
| `status.register` | Widgets melden ihre Datenpunkte (JSON, `source` = Widget-Id, Hash; nur bei Änderung, sonst 1×/Tag) |
| `status.<cat>.sources` | zusammengeführte Anmeldungen; ohne Erneuerung nach 30 Tagen vergessen |
| `status.<cat>.list` | Einträge: id, name, room, since, last, count, active, snoozedUntil, ackedAt, closedBy, reopenedAfter, minLevel, level (aktueller Wert), unit |
| `status.<cat>.cmd` | `ack:` `snooze:[@Tage]` `unsnooze:` `add:[@since]` `remove:` `reopen:<id>[@closedAt]` `import:<JSON>` `ignore:` `unignore:` — Text oder JSON (auch Array); Text nimmt mehrere Ids kommagetrennt; `<id>` darf Seriennummer/Geräte-Id sein. Abarbeitung nacheinander (`_statusSerial`), danach ack=true |
| `status.<cat>.cmdResult` | Ergebnis des letzten Befehls: `{ts, cmd, ok, done, errors, notes?}` — vor dem ack geschrieben |
| `status.<cat>.ignored` | nie zu merkende Datenpunkte: `{id, name, ignoredAt}`; Widgets blenden sie aus |
| `status.<cat>.event` | `new` / `reopened` (mit `ackedAt`; nach `reopen:` zusätzlich `reason: "manual"`) / `closed` (`reason` ack, auto, remove, ignored) |
| `status.<cat>.history` | geschlossene Einträge, neueste zuerst: id, name, room, since, closedAt, reason (ack/auto), levelBefore, levelAfter, unit, count, prevClosedAt, imported |

Gespeicherte Filter: `main.js` liest `config.dashboard`, `config.group-defs` und
`config.popup-config` (beim Start und 1 s nach jeder Änderung), sammelt die Optionen jeder
`statusoverview` und gibt sie an `engine.setWidgetOptions`. Eine Anmeldung, deren Widget dort
gefunden wird, zählt nur noch mit dessen `excludeIds` / `excludeIdPatterns` /
`filterAdapters` und nur, solange dort `latch<Cat>` an ist. Räume/Funktionen bleiben beim
Browser (bräuchten die Enums). Namen: ist der gemeldete Name nur das letzte Id-Segment
(`vehicleSoc`), nimmt der Adapter einen `title`-State darüber oder den Namen des Kanals/Geräts.
Test: `test/status-latch-adapter.test.js`.

Schema: `RowClickSetting` (`"auto" | ClickAction`) kam als nackter `tsType` heraus. Der
Generator kennt jetzt „String-Literale + EIN benannter Objekttyp“ → `type: ['string','object']`,
`enum`, `objectRef`; `validate.js` prüft ein Objekt gegen `objectRef`, `render.js` schreibt
`"auto" | ClickAction`. `{id}`-artige Platzhalter zählen in `TEMPLATE` als Vorlage, nicht
als unbekannter Datenpunkt. Rezept `batterie-merkliste`. Tests: `test/status-latch.test.js`,
`tools/tests/status-overview-latch.mjs`.

### Layout `history` (Zuletzt gewechselt)

Liest `status.<cat>.history` der eingeschalteten Kategorien (`catBattery`/`catUnreach`/`catAlarm`),
eigene Komponente `StatusHistoryLayout` (der Export `StatusOverviewWidget` verzweigt nach Layout,
damit ein Layoutwechsel neu mountet). Meldet nichts an — die Latch-Optionen sind dort tot.

| Teil | |
| --- | --- |
| Optionen | `maxAgeDays`, `showReason`, `showDuration`, `showLifetime` — `onlyLayouts: ['history']`; die Live-Optionen (catWindow, latch…, rowActions, sortBy …) `onlyLayouts` = die übrigen sechs Layouts (Overlay `WIDGET_OPTION_NOTES.statusoverview`) |
| Messung | Variante `history` in `COUNTED.statusoverview` mit eigenem `mock` (12 Verlaufseinträge); `line()` nimmt ein Varianten-`mock`. `rowButtons` ist `notForVariants` |
| Adapter | `list` behält geschlossene Einträge für die Nachkontrolle, `history` hält den Wechsel; Aufbewahrung `statusHistorySize` (50) / `statusHistoryDays` (730), der neueste Eintrag je id bleibt immer; Einmal-Import aus `0_userdata.0.Batterien.Verlauf`, solange `history` leer ist |
| Tests | `test/status-latch.test.js` (Verlauf, reopen, import, Aufbewahrung), `tools/tests/status-overview-latch.mjs` (Helfer), `npm run test:status-history-ui` (Dev-Server) |

### Custom-Raster aus festem Layout (#768)

Beim Wechsel auf `custom` baut der Editor das bisherige Layout als Raster nach — Vorlagen in
`src-vis/utils/customGridPresets/` (rein, ohne React). Der Schema-Generator rechnet sie mit
Standard-Optionen als `widgets.<typ>.customFromLayout.<layout>` ins Schema; sie sind die einzige
Stelle, an der ein Modell die Felder/Komponenten eines Widgets für das Raster sieht.

| Teil | |
| --- | --- |
| MCP | `aura_widget_schema` nennt die Layouts mit Vorlage, `customFrom` gibt das JSON aus; Warnung „custom ohne customGrid“ verweist darauf; Rezept `custom-aus-layout` |
| Raster | neue Felder `CustomGridDef.bg` / `borderColor` (Karten-Fläche); Zellfarben über Widget-Variablen `--aura-state-color`, `--aura-value-color`, `--aura-card-*` (`CustomGridView cssVars`) |
| Tests | `tools/tests/custom-grid-presets-logic.mjs` (in `npm test`), `tools/tests/custom-grid-from-layout.mjs` (Browser: Original neben Custom, Editor-Ablauf), MCP-Check in `tools/tests/mcp.mjs` |

### Kreismenü und Diagramm im Custom-Raster (#838)

| Teil | |
| --- | --- |
| Kreismenü | Komponente `circle-menu` bei Thermostat, Rollladen, Auswahlfeld und Raumklima (`targetControl`); Preset von `layout: 'circle'` = diese Zelle (`customGridPresets/circle.ts`) |
| Freies Kreismenü | Zelle `select` mit `selectDisplay: 'circle'`, optional `circleStep` + `min`/`max`; Rezept `zelle-kreismenue` |
| Diagramm | Zellentyp `widget`: Spiegel eines Diagramm-Widgets über `embedWidgetId` (chart/echart/echartsPreset) aus Tabs oder Popup-Ansichten (Popup = Vorlage, `{{dp}}` bleibt leer); Rendering über `EmbeddedWidget` (wie das Spiegel-Widget). Selbst-Spiegel und gegenseitige Spiegel zeigen einen Hinweis (`MirrorChainContext`), `aura_validate` warnt beim Selbst-Spiegel. `chartSource: 'own'` (#1098): eigener Verlauf von `chartDp` bzw. dem Haupt-DP (`CellChart`, recharts lazy), Einstellungen `chartRange/chartStyle/chartColor/chartYAxis/chartXAxis/chartGrid`; `historyReads` prüft, ob der DP geloggt ist. Rezept `geraet-mit-eigenem-verlauf` |
| Eigenes Diagramm | echart im Layout `custom`: Komponente `chart` = die Diagrammfläche samt Chips und Blätterleiste, ohne Titel/Icon (`EChartWidget` rendert dafür `EChartBody` mit Layout default) |
| Komponenten-Schlüssel | `utils/customGridComponents.ts` (Editor-Auswahl) → Schema `widgets.<typ>.customGridComponents` (+ Schlüssel aus `customFromLayout`); `aura_validate` warnt bei unbekanntem `componentKey` |
| Raumklima | `targetControl`, `minTemp`/`maxTemp`/`step`/`presets`; Rezepte `raumklima-soll`, `geraet-mit-verlauf`; Metrik-Modifier `targetControl` |
| Tests | `climate-setpoint.mjs`, `select-cell-circle.mjs`, `custom-cell-chart.mjs` (Browser), `custom-grid-presets-logic.mjs` |

## Verknüpfte Tabs (#896)

Ein Tab mit `link: { sectionId, tabId }` hat keine eigenen Widgets (`widgets: []`), er zeigt die des
Originals. Name, Slug, Symbol, Reihenfolge, Bedingungen und Marker gehören dem Link, Widgets und PIN
dem Original.

| Teil | |
| --- | --- |
| Adressierung | `findTab(…, { followLink: true })` liefert das Original plus `linkedVia`. So adressieren `aura_tab` und alle Widget-Schreibwege (`resolveTargetHost`). Umbenennen, Verschieben, Kopieren und Löschen gehen ohne `followLink` an den Link selbst |
| Übersicht | `aura_dashboard` druckt den Link als „verknüpft mit Layout / Bereich / Tab (Widgets nur im Original)“, ohne Zeilenbudget |
| Frontend | `App.tsx`: `tabsOfSection` setzt die Widgets des Originals ein (inkl. entsperrtem Inhalt), die PIN-Abfrage läuft mit dem Schlüssel des Originals (`pinGate`) |
| Tests | `tools/tests/tab-link-logic.mjs` |

## Neuer Tab in einem PIN-geschützten Bereich

Ein Bereichs-PIN hält die Tabs des Bereichs im Tresor (`content.tabs`); der Stub in `config.dashboard`
ist nur das Menü. Ein Tab, der nur im Stub steht, ist im Frontend ein leerer Eintrag in der Tab-Leiste
und fiel früher beim nächsten Speichern im Editor bzw. bei „PIN entfernen“ weg.

| Stelle | Verhalten |
| --- | --- |
| `aura_create_tab`, `aura_copy_node` (Ziel) | `sectionGate`: Bereich nicht freigegeben → Ablehnung vor der Sicherung; freigegeben → Tab landet im Tresor |
| `flushHydrated` | Freigegebener Bereich: Tab-Liste im Tresor folgt dem Stub (neue Tabs, Reihenfolge, Name/Icon); Tabs nur im Tresor bleiben erhalten |
| `hydrateReleased` | markiert eingesetzte Tabs (`_mcpHydrated`, wird beim Schreiben entfernt) — ein geleerter Tab wird als leer geschrieben |
| `lockedView` | `missing: true` für Tabs ohne Tresor-Eintrag → `missingContentHint` statt „nicht freigegeben“ |
| `aura_dashboard` | `[über MCP bearbeitbar: Bereich]` bzw. `: Tab` |
| Editor / Adapter | `mergeProtectedContent` und `restoreView` behalten Tabs, die nur im Stub stehen |
| Tests | `tools/tests/mcp.mjs` („A new tab in a PIN-protected section“) |

## Widgets mit eigener PIN

Zwei Arten, beide nur mit benannten PINs (`codes` im Tresor):

| | Bedienschutz | Sichtschutz |
| --- | --- | --- |
| Feld | `options.actionPin = { pinCode, relock, windowSec, dps, hideLock }` | oben am Widget: `pinCode` (+ `pin` KEEP/LINK aus dem Editor) |
| Tresor | nichts — Prüfung über `POST /api/aura/pin/verify` | Scope `widget`, Schlüssel `widget:<id>`, Inhalt = ganzes Widget |
| State | unverändert | Stummel: Platz + Typ, `pinProtected`, `pinLength`, `pinCode`, `title`/`datapoint` leer |
| MCP | normal lesbar/schreibbar | `locateWidget` lehnt Änderungen am Stummel ab; nur `aura_compact` |
| Frontend | `hooks/widgetPinGate.ts` im Schreibweg von `useIoBroker().setState` | `WidgetFrameGate` → `LockedWidgetTile` → `pin/unlock` |

Sichtschutz gibt es nur für Widgets direkt in einem offenen Tab; in einem geschützten Tab/Bereich wird
die Widget-PIN beim Split entfernt (subsumiert), ein dorthin verschobener Stummel vorher aus dem Tresor
befüllt (`inflateWidgetStubsInViews`). Fehlversuche zählen pro benannter PIN (`code:<id>`), geteilt von
`pin/unlock` und `pin/verify`.
