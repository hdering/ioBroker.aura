# CSS & JS

Eigenes CSS und JavaScript global oder pro Layout einbinden (Geltungsbereich oben rechts).

| Editor | Wirkung |
| --- | --- |
| Syntaxprüfung | Fehler beim Tippen rot unterstrichen, Punkt am Zeilenrand; Meldung beim Darüberfahren |
| Vorschläge | erscheinen beim Tippen, `Strg+Leertaste` öffnet sie an jeder Stelle; Einträge aus dem eigenen Dashboard stehen oben |
| **Formatieren** · `Umschalt+Alt+F` | rückt ein und ordnet den Code; bei einem Syntaxfehler bleibt der Text unverändert, die Meldung nennt die Zeile (anklickbar) |
| `Strg+Z` · `Strg+Y` | Rückgängig / Wiederholen, auch fürs Formatieren |
| `Strg+F` | Suchen und Ersetzen |
| `Tab` · `Umschalt+Tab` | rückt die Zeile bzw. die markierten Zeilen ein / aus |
| `Esc`, dann `Tab` | verlässt das Feld |

| Cursor steht … | Vorschläge |
| --- | --- |
| am Zeilenanfang, nach `.` | Aura-Klassen ([CSS-Klassen](./css-klassen)), eigene Widget-Klassen, `.aura-widget-type-…` / `.aura-page-…` / `.aura-tab-…` mit Typen und Slugs des Dashboards |
| nach `[` | Daten-Attribute wie `[data-aura-widget="…"]` |
| nach `:` hinter einem Selektor | Pseudoklassen (`:hover`, `:not()`, `::before` …) |
| im Regelblock | CSS-Eigenschaften |
| hinter `eigenschaft:` | Theme-Variablen als `var(--…)` ([Design-Tokens](./design-tokens)) |
| nach `--` | Theme-Variablen und `--aura-*`-Variablen |
| JS: nach `aura.` / `window.aura.` | API-Funktionen mit Signatur (Tabelle unten) |
| JS: sonst | Schlüsselwörter und eigene Funktionen/Variablen |

## Custom CSS

![](./assets/css-js-css.png)

Überschreibt Theme-Variablen und Widget-Styles per CSS.

| Selektor | trifft |
| --- | --- |
| `.aura-tabs` | Tab-Leiste, oben wie unten |
| `.aura-tabs-top` | Tab-Leiste über dem Dashboard |
| `.aura-tabs-bottom` | Tab-Leiste als Fußzeile |
| `.aura-widget-type-<typ>` | alle Widgets eines Typs |
| `.aura-widget-title` · `.aura-widget-icon` · `.aura-widget-value` | Titel, Icon, Wert in jedem Widget |

```css
.aura-tabs-bottom {
    padding-bottom: calc(12px + env(safe-area-inset-bottom));
}
```

Alle Selektoren: [CSS-Klassen](./css-klassen). Farben und Maße besser über [Design-Tokens](./design-tokens).

## Custom JS

![](./assets/css-js-js.png)

JavaScript läuft mit den Frontend-Berechtigungen und kann ioBroker-Datenpunkte lesen und schreiben. API über `window.aura`:

| Funktion | |
| --- | --- |
| `setState(id, val, ack?)` | Wert schreiben |
| `getState(id)` | aktuellen Wert lesen |
| `subscribeState(id, cb)` | Live-Updates abonnieren |
| `getObject(id)` | Objektdefinition lesen |
| `getObjectView(type, start?, end?)` | Objekte eines Typs lesen (`state`, `channel`, `device`, `enum`, `instance` …) |
| `sendTo(target, command, payload, timeoutMs?)` | Adapter-Nachricht senden |
| `registerFn(name, fn)` | Funktion für `callback("name", dp)` in der [Wert-Umrechnung der Listen](../widgets/liste#eigene-funktionen) anmelden |
| `unregisterFn(name)` | Funktion wieder abmelden |

Bis auf `registerFn`/`unregisterFn` stehen dieselben Funktionen ohne Custom JS im [HTML-Widget](../widgets/html#datenpunkte-schreiben) und im
`htmlTemplate` der [Wert-Anzeige](../widgets/wert-anzeige) bereit.

Externe Skripte über `@import url('…');` am Anfang einbinden.
