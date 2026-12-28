# Dashboard-Rezepte (Seiten-Assistent, #1089) — worauf achten

Die Vorlagen des Seiten-Assistenten sind Daten (JSON), keine Widgets. Ein Rezept beschreibt
Abschnitte mit **Plätzen** (Slots). Jeder Platz sagt, wonach gesucht wird (`need`) und welches
Widget daraus wird. Der Auflöser (`src-vis/utils/dashboardRecipes.ts`) sucht passende Datenpunkte,
der Seitenbauer (`src-vis/utils/recipeWidgets.ts`) macht die Widgets.

Nicht verwechseln: `aura_recipes` / `public/ai/aura-recipes.json` (`npm run recipes`) sind
die **Widget-Rezepte** des MCP. Mit diesen hier haben sie nichts zu tun.

## Zwei Dateien, ein Weg

| Datei | Rolle |
|---|---|
| `src-vis/data/dashboardRecipes.json` | **Quelle.** Nur hier bearbeiten. Wird in den Build eingebaut (Fallback). |
| `dashboard-recipes/recipes.json` | **Veröffentlicht.** Jede AURA holt sie beim Öffnen des Assistenten von GitHub (main). Nie von Hand bearbeiten. |

Veröffentlichen: `npm run dashboard-recipes:publish`, dann committen und pushen.
`-- --check` sagt nur, ob Quelle und veröffentlichte Datei auseinanderliegen.

**Veröffentlichen geht sofort an alle Installationen.** Deshalb nur auf ausdrückliche
Freigabe des Nutzers. Vorher zeigen, was sich ändert. Zwischenstände bleiben in der Quelle.
Eine Code-Änderung auf main ohne Veröffentlichung erreicht niemanden vor dem nächsten Release.

Jede veröffentlichte Änderung an einem Rezept (auch nur ein Text) zeigt allen Nutzern einen
Punkt am Button „Seiten-Assistent“ und „Neu“/„Geändert“ im Dialog (`recipeNews`,
`store/recipeNewsStore.ts`), bis der Nutzer ihn dort bestätigt. Kleinkram also sammeln und gebündelt veröffentlichen.

## Format-Nummer — die wichtigste Regel

Ältere AURA-Versionen holen dieselbe Datei. Nutzt ein Rezept etwas, das erst neuer Code kann,
bekommen sie sonst halb funktionierende Seiten. Unbekannte Felder werden dort stillschweigend
ignoriert, zum Beispiel `where: "outdoor"`: Die alte Version nimmt dann irgendeinen Temperaturfühler.

`RECIPE_FORMAT` in `src-vis/utils/recipeSource.ts` erhöhen und das Rezept mit
`"format": <neue Zahl>` markieren, wenn das Rezept etwas braucht, das es vorher nicht gab:

- eine neue `need.kind` (wie `presence`) oder ein neues Feld in einem need (`where`, `flow` …)
- ein neuer `derive`-Wert oder `period`-Wert
- ein neues Feld an Slot oder Abschnitt (`columns`, `height`, `options` bei Gerätewidgets …)
- ein neuer `merge`-Schlüssel oder `bucket`-Wert, den der Seitenbauer erst neu kann
- ein Widget-Typ, der neu in `ALLOWED_WIDGETS` (recipeSource.ts) kommt
- eine Widget-Option, die erst die neue Widget-Version kennt (z. B. `periodValue: "rate"`)

Nur das Rezept markieren, das es braucht. Die anderen bleiben ohne `format` und erreichen
weiter alle. Im Zweifel erhöhen: Ältere Versionen behalten dann ihre mitgelieferte Fassung,
das ist harmlos.

Nicht nötig ist das bei reinen Datenänderungen mit bekannten Bausteinen, also anderen
Plätzen, Texten, Reihenfolgen, Spans oder Höhen, oder wenn ein Rezept vorhandene need-Arten neu kombiniert.

## Vorlage ausblenden oder zurückziehen

`"hidden": true` am Rezept, nicht eine höhere Format-Nummer. Bei einer höheren Nummer würde
AURA auf die mitgelieferte Fassung zurückfallen und sie trotzdem zeigen.
- In der Quelle: Das Rezept bleibt erhalten, wird aber nicht angeboten.
  Nur der Dev-Server zeigt es trotzdem.
- In der veröffentlichten Datei zieht `{ "id": "…", "hidden": true }` auch die mitgelieferte
  Fassung bei allen Installationen zurück, z. B. bei einer fehlerhaften Vorlage.

Im Dev-Server (`npm run dev`) zeigt der Assistent immer die lokale Quelle, auch Unveröffentlichtes und Ausgeblendetes (`hidden`).
Unten steht dann „Vorlagen aus dem Quellcode“. Den GitHub-Weg im Dev testen:
`localStorage.setItem('aura-recipes-remote', '1')`.

## Sicherheit

Ferne Rezepte gehen durch `mergeRemoteRecipes`:
- `checkRecipe` muss sauber sein.
- Nur Widget-Typen aus `ALLOWED_WIDGETS` sind erlaubt.
- Optionen, die etwas laden oder ausführen (html, url, script, template, css, clickAction, href, code …), werden entfernt.

Keine Rezepte mit HTML-, iframe- oder URL-Inhalten bauen. `ALLOWED_WIDGETS` nicht um Typen
erweitern, die fremde Inhalte laden. Klick-Verknüpfungen zwischen Tabs (Übersicht → Detail)
gehen über `link` am Slot, nicht über Optionen.

## Regeln für Rezepte

- **Slot-IDs eindeutig im ganzen Rezept**, nicht nur im Abschnitt. Die Auswahl des Nutzers
  (`picks`) und das Abschalten hängen an der ID. Neue IDs nie umbenennen, wenn es sie schon gibt.
- **Texte immer `de` und `en`** (`label`, `title`, `description`, `subtitle`).
- **Section-Icons: Lucide-Namen** (`Zap`, `Flame`, `PlugZap`), wie die übrigen Abschnitte.
- Gleiche Seitenart, gleicher Aufbau: Strom, Gas und Wasser haben dieselben Kacheln
  (Zählerstand, Heute, Gestern, Monat, Jahr) und dieselben vier Verlaufs-Diagramme.
  Eine neue Medium-Seite daran ausrichten.
- Stil wie das Prod-Dashboard des Nutzers:
  - Bänder über die volle Breite, Breite in Anteilen von 6 (`span`).
  - Alle Widgets eines Bandes gleich hoch. Ein kleines Widget neben einem großen wird gestreckt, also gleich große zusammenlegen oder `height` setzen.
  - Gerahmte Abschnittsköpfe, Wert-Kacheln `span` 1.
- **Harmonisch, wie die Prod-Seiten:** ein Kopf pro Seite (gerahmt, mit Untertitel), kein
  zweiter Abschnittskopf darunter. Spalten enden etwa gleich hoch, keine leeren Flächen.
  Kleine Dinge klein: die Haustür als `lock` im Layout `compact` (`height` 76,
  `statusOnEdge`), nicht als großes Widget. Nach Raum gruppierte Listen in einem
  `columns`-Abschnitt teilt der Seitenbauer zwischen Räumen auf die Spalten auf.
- Listen dürfen nicht scrollen. Die Höhe rechnet der Seitenbauer (`listPx`, nach Raum
  gruppiert `groupedListPx`). Neue Zeilenarten im Browser nachmessen.
- Werte eines Adapters ohne Geräteerkennung (UniFi …): `need` `adapter` plus `state`, ein
  Datenpunkt unter der Instanz, `*` für eine Ebene beliebigen Namens (`*.health.www.latency`).
  `widget` `value` gibt eine Kachel, `chart` einen Verlauf (fällt weg, wenn nicht
  aufgezeichnet; mehrere mit gleichem `merge` werden ein Diagramm). Einheit, Faktor und
  Farbe stehen in `options` (`unit`, `valueFactor`, `decimals`, `color`). Seit Format 2.
  Mehrere Router oder Geräte für denselben Platz: `state` (und `options` für Faktor/Einheit)
  in jedes `adapter`-need der Alternativen, z. B. UniFi `*.health.wan.rx_bytes-r` oder
  FRITZ!Box (`tr-064`) `states.wanReceiveRate`. Gefunden wird, was läuft; Plätze, die nur
  ein Adapter kann, fehlen beim anderen. Die Datenpunkte aus dem Adapter-Quellcode nehmen,
  nicht raten.
- Listen mit `many` und `groupBy: "room"`: eine Trennlinie je Raum. Fenster/Türen werden
  Kontaktzeilen, Rauch/Wasser Alarmzeilen, beide mit Batterie-Warnung. Seit Format 2.
- Widgets, die ioBroker selbst lesen (`adapterstatus`, `scriptstatus`, `adapterlogs`,
  `messages`): ein ganzer Tab, `span` 6, `height` 1100. Ein `adapter`-need entscheidet nur,
  ob die Seite angeboten wird (Skripte nur mit javascript).
- Farben pro Medium kommen aus dem Code (`TONE` in recipeWidgets.ts: Strom rot, Gas gelb,
  Wasser blau), nicht aus dem Rezept.

## Raumseiten (Rezept `room`)

Ein Aufbau für alle Räume, keine Auswahl: Statusband, zwei Listen (Licht/Schalter und
Rollläden), Klima, Mediaplayer. Was im Raum ist, bestimmt `roomEnums.ts` (`roomRole`), wie es
steht `roomPage.ts`. Seit Format 6.
- Fehlt ein Block oder schaltet ihn der Nutzer ab, füllen die Nachbarn Breite und Höhe.
- Die Seite endet bei 1280 × 800 (`tabletRows`), größere Bildschirme strecken sie. Der
  Assistent stellt dafür im neuen Bereich „Fensterhöhe füllen“ und zwei Spalten unter 1280 px ein.
- Heizkreise und Heizungsschalter sind neben einem Thermostat nur Anzeige, ohne Thermostat
  schaltbar. Wird die Seite sonst zu lang, entfallen sie neben dem Thermostat.
- Nachmessen: `node tools/tests/room-page-fit.mjs --dump <ordner>` meldet Scrollen und gekürzte
  Texte; `recipe-room-ui.mjs` klickt den Assistenten bis zum Anlegen durch.

## Herkunft einer Seite (`tab.recipe`)

Der Assistent merkt sich am Tab, woraus er entstand (`utils/recipeOrigin.ts`): Vorlage, Raum,
Stand der Vorlage, Datenpunkte je Slot, Auswahl des Nutzers, Prüfsumme der Widgets. Weicht der
Stand der Vorlage ab, bietet der Assistent die Seite unter „Aktualisierungen“ an (`utils/recipeUpdate.ts`).
- **Jede inhaltliche Änderung an einem Rezept löst dieses Angebot aus**, sofern die Seite dadurch
  anders aussieht. Kleinkram bündeln.
- **Slot-IDs und Rezept-IDs nie umbenennen**: Angelegte Seiten verweisen darauf.
- Ändert sich nur der Code hinter einer Vorlage (z. B. `roomPage.ts`), bleibt ihr Stand gleich.
  Soll das als neue Fassung zählen, `rev` im Rezept hochzählen.
- Die Notiz nennt Datenpunkte. Bei PIN-Tabs gehört sie in den Tresor, nie auf den Stub.

## Prüfen, bevor veröffentlicht wird

1. `node tools/tests/dashboard-recipes-logic.mjs`: Der Test prüft alle Rezepte der Quelle mit
   `checkRecipe` und dass die veröffentlichte Datei vollständig durchgeht.
2. Gegen echte Objekte:
   `node tools/tests/dashboard-recipes-logic.mjs --objects <objects.jsonl>`.
   Prod-Objekte liegen in CT 102, nicht CT 101.
3. Die Seite ansehen, mit echten Werten und neben der Prod-Seite, die Vorbild ist:
   `node tools/tests/recipe-preview.mjs --recipes <ids> --values http://192.168.188.40:8087 --compare-tab <tabId>`
   (Dev-Server muss laufen). Mit `--objects` nimmt es auch den Objektbaum aus Prod; dem Klon
   fehlen Instanzen (z. B. unifi), Vorlagen dafür findet der Assistent sonst nicht. Die Werte und die Vorbild-Seite liest das Werkzeug nur über die
   simple-api aus Prod; Schreiben blockt das Harness. Ohne `--values` hat die Vorschau keine
   Werte (der Dev-Server hängt am Klon .140), Kontakte stehen dann alle auf „Offen“.
   Prüfen: gleicht die Seite der Vorbild-Seite, Hilfslinien, nichts abgeschnitten, Spalten
   und Bänder gleich hoch.
4. Neue need-Arten oder Felder bekommen Testfälle im selben Testskript.
5. Für Nutzer sichtbare Änderung: englischer Bullet in `RELEASE_NOTES.md` (feat:/fix:, `(#1089)`).
   Ein nur veröffentlichtes Rezept ohne Code-Änderung braucht keinen. Es kommt ohne Release.
