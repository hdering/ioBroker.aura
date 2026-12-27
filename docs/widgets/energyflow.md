# Energiefluss

Das Haus in der Mitte, rundherum beliebige Knoten – PV, Netz, Speicher, Verbraucher. Jeder Knoten ist ein Leistungs-Datenpunkt; die Linien laufen rechtwinklig über eine Sammelschiene ins Haus, Punkte zeigen Richtung und Stärke des Flusses. Funktioniert mit jedem Adapter, evcc ist nicht nötig.

![](./assets/energyflow/default.png)

## Knoten

**Datenpunkte → Knoten bearbeiten** öffnet die Liste. Reihenfolge auf einer Seite = Reihenfolge der Liste (Pfeile).

![](./assets/energyflow/settings.png)

| Feld | | |
| --- | --- | --- |
| `role` | `source` · `grid` · `battery` · `consumer` | Richtung: Erzeuger fließen ins Haus, Verbraucher hinaus; Netz positiv = Bezug, Speicher positiv = Entladen |
| `side` | `top` · `bottom` · `left` · `right` | leer = nach Rolle: Erzeuger oben, Netz rechts, Speicher links, Verbraucher unten |
| `label`, `icon` | | Name und Icon; leer = nach Rolle |
| `parent` | Haus · Knoten | „Hängt an“: Knoten sitzt hinter einem anderen, siehe unten |
| `powerDatapoint` | W/kW | Einheit aus `common.unit`, JSON-Pfad erlaubt (`…status.battery?power`) |
| `invert` | | Vorzeichen umkehren |
| `socDatapoint` | % | Ladestand als Ring (Speicher, Fahrzeug) |
| `energyDatapoint` | Wh/kWh | Tageswert; Netz: Bezug, Speicher: geladen |
| `energy2Datapoint` | Wh/kWh | nur Netz (Einspeisung) und Speicher (entladen) |
| `color` | | Linienfarbe; leer = nach Rolle |
| `clickAction`, `popup` | | Klick-Aktion des Knotens (Popup, Tab, Link …); aus = Klick-Aktion des Widgets |

## Knoten hinter Knoten

Unterverteilung → Herd, Wechselrichter → PV-Strings: **Hängt an** auf den anderen Knoten stellen.

![](./assets/energyflow/children.png)

| | |
| --- | --- |
| Seite | die des Elternknotens, eine Reihe weiter außen |
| Ebenen | eine |
| Haus | zählt nur Knoten, die direkt am Haus hängen |
| Elternknoten ohne `powerDatapoint` | zeigt die Summe der Knoten dahinter |
| `showRest` | Zeile „Rest“: eigener Wert minus Knoten dahinter |

## Übernehmen

| Knopf | Ergebnis |
| --- | --- |
| **Aus evcc.0 übernehmen** | PV, Netz, Speicher (Leistung + Ladestand) und jeder Ladepunkt als Verbraucher (Fahrzeug-Ladestand, Wärmepumpe/Heizstab mit Flammen-Icon) |
| **Aus *Instanz* übernehmen** | PV, Netz, Speicher und Hausverbrauch eines erkannten Energie-Adapters (SMA, Fronius, Kostal, Shelly …) |
| **Knoten hinzufügen** | Neuer Verbraucher; die Datenpunktauswahl zeigt nur Leistungs-Datenpunkte (abschaltbar über „Nur Leistung“) |

Übernommen wird nur, was noch nicht in der Liste steht.

## Haus

| Option | |
| --- | --- |
| `homePowerDatapoint` | Hausverbrauch; leer = Summe aus Erzeugern, Netz und Speicher |
| `homeEnergyDatapoint` | Tageswert unter der Leistung |
| `homeClickAction`, `homePopup` | Klick-Aktion des Hauses; aus = Klick-Aktion des Widgets |

## Optik

| Option | Standard | |
| --- | --- | --- |
| `powerUnit` | `kW` | `kW` · `W` · `auto` (unter 1000 W in Watt) |
| `sizeScale` | `1` | Größe des Diagramms |

Passen die Knoten einer Seite nicht in die Breite, wird das Diagramm gleichmäßig verkleinert; die Höhe folgt der Zahl der Knoten, der Rest scrollt.
