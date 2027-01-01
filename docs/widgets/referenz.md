# Widget-Referenz (Primer)

Maschinenlesbarer Katalog aller Aura-Widgets — Single Source of Truth für Layouts, Optionen und Farben. Für optische Mockups **zuerst diese Seite und die [Design-Tokens](../einstellungen/design-tokens) lesen**, dann die Einzelseiten für Details/Screenshots. Rohdaten: [`catalog.json`](./catalog.json).

Nicht nur das Default-Layout verwenden: jedes Widget kann in **allen** unten gelisteten Layouts gerendert werden.

## Steuerung & Anzeige

| Widget | `type` | Layouts | Default-Grid (w×h) |
| --- | --- | --- | --- |
| [Rollladen](./rollladen) | `shutter` | `default` · `compact` · `minimal` · `circle` · `custom` | 9×6 |
| [Dimmer](./dimmer) | `dimmer` | `default` · `compact` · `minimal` · `custom` | 11×6 |
| [Countdown](./countdown) | `countdown` | `default` · `compact` · `custom` | 12×6 |
| [Schieberegler](./schieberegler) | `slider` | `default` · `custom` | 11×5 |
| [Thermostat](./thermostat) | `thermostat` | `default` · `compact` · `minimal` · `dial` · `circle` · `custom` | 11×7 |
| [Wert-Anzeige](./wert-anzeige) | `value` | `default` · `card` · `compact` · `minimal` · `custom` | 11×5 |
| [Gauge](./gauge) | `gauge` | `default` | 11×8 |
| [Füllstandsanzeige](./fuellstandsanzeige) | `fill` | `default` · `battery` · `bar` · `segments` · `wave` | 9×9 |
| [Drehregler](./drehregler) | `knob` | `default` · `knob-scale` · `knob-endless` · `custom` | 8×8 |
| [Fenster-/Türkontakt](./fensterkontakt) | `windowcontact` | `default` · `card` · `compact` · `minimal` · `custom` | 11×5 |
| [Türschloss](./tuerschloss) | `lock` | `default` · `card` · `compact` | 11×5 |
| [Binärsensor](./binaersensor) | `binarysensor` | `default` · `card` · `compact` · `minimal` · `custom` | 11×5 |
| [Raumklima](./raumklima) | `climate` | `default` · `custom` | 12×7 |
| [Datumswähler](./datumswaehler) | `datepicker` | `default` · `card` · `compact` · `minimal` | 11×5 |
| [Eingabefeld](./eingabefeld) | `input` | `default` · `compact` · `custom` | 12×4 |
| [Auswahlfeld](./auswahlfeld) | `enum` | `default` · `compact` · `minimal` · `card` · `circle` · `custom` | 12×6 |
| [Diagramm (einfach)](./diagramm) | `chart` | `default` · `card` | 12×6 |
| [Verlaufstabelle](./verlaufstabelle) | `historytable` | `default` | 12×6 |
| [Szenen](./szenen) | `scenes` | `default` · `card` | 8×8 |
| [Ansagen](./ansagen) | `announcements` | `default` | 8×8 |
| [Diagramm (erweitert)](./diagramm-erweitert) | `echart` | `default` · `custom` | 12×6 |
| [Diagramm (Verteilung)](./verteilung) | `energiebilanz` | `default` | 8×8 |
| [eCharts](./echarts) | `echartsPreset` | `default` | 12×6 |
| [RGB-Licht](./rgb-licht) | `light` | `light-all` · `light-brightness` · `light-color` · `light-temperature` · `custom` | 12×6 |
| [Mediaplayer](./mediaplayer) | `mediaplayer` | `default` · `compact` · `custom` | 12×6 |
| [Statische Liste](./liste) | `list` | `default` · `card` · `compact` · `minimal` | 12×6 |
| [Dynamische Liste](./dynamische-liste) | `autolist` | `default` · `card` · `compact` · `minimal` · `count` | 12×6 |
| [Schnellzugriff-Chips](./chips) | `chips` | `default` | 12×6 |
| [HTTP-Aktion](./http-aktion) | `httpRequest` | `default` · `compact` · `minimal` · `custom` | 12×6 |
| [Universal-Widget](./universal-widget) | `universal` | `custom` | 12×6 |

## Spezial

| Widget | `type` | Layouts | Default-Grid (w×h) |
| --- | --- | --- | --- |
| [Uhrzeit](./uhrzeit) | `clock` | `default` · `card` · `minimal` · `custom` | 11×6 |
| [Wetter](./wetter) | `weather` | `default` · `effects` · `compact` · `minimal` · `outlook` · `stats` · `custom` | 12×8 |
| [Kalender](./kalender) | `calendar` | `default` · `card` · `compact` · `minimal` · `agenda` · `custom` | 12×6 |
| [evcc – Laden & Energie](./evcc) | `evcc` | `default` · `compact` · `flow` · `rail` · `bar` · `battery` · `production` · `consumption` · `loadpoints` · `custom` | 12×6 |
| [Energiefluss](./energyflow) | `energyflow` | `default` | 12×6 |
| [Kamera](./kamera) | `camera` | `minimal` · `default` · `custom` | 12×6 |
| [Bild](./bild) | `image` | `default` · `custom` | 12×6 |
| [Diashow](./diashow) | `slideshow` | `default` · `viewer` | 12×8 |
| [Nachrichten (RSS)](./nachrichten) | `feed` | `default` · `card` · `ticker` · `single` | 8×8 |
| [Müllabfuhr](./muellabfuhr) | `trash` | `default` | 12×6 |
| [Müllabfuhr-Zeitplan](./muellabfuhr-zeitplan) | `trashSchedule` | `default` · `list` · `compact` | 12×6 |
| [JSON-Tabelle](./json-tabelle) | `jsontable` | `default` | 13×6 |
| [iFrame](./iframe) | `iframe` | `default` | 12×6 |
| [HTML](./html) | `html` | `default` | 12×6 |
| [Web-Komponente](./web-komponente) | `webcomponent` | `default` | 12×6 |
| [Zustandsbild](./zustandsbild) | `stateimage` | `default` · `card` · `compact` · `minimal` · `custom` | 12×6 |
| [Adapter-Status](./adapter-status) | `adapterstatus` | `default` | 12×6 |
| [Skript-Status](./skript-status) | `scriptstatus` | `default` | 12×6 |
| [Schaltzentrale](./schaltzentrale) | `automation` | `default` | 10×10 |
| [Adapter-Logs](./adapter-logs) | `adapterlogs` | `default` | 12×6 |
| [Meldungen](./meldungen) | `messages` | `default` · `count` | 12×6 |
| [Alarmanlage](./alarmanlage) | `alarm` | `default` | 12×6 |
| [Karte](./karte) | `map` | `default` | 12×6 |
| [Karussell](./karussell) | `carousel` | `default` | 12×6 |

## Layout

| Widget | `type` | Layouts | Default-Grid (w×h) |
| --- | --- | --- | --- |
| [Abschnittstitel](./abschnittstitel) | `header` | `default` · `compact` · `minimal` · `framed` | 14×2 |
| [Button](./button) | `button` | `default` · `compact` · `minimal` · `custom` | 6×4 |
| [Gruppe](./gruppe) | `group` | `default` | 12×6 |
| [Panels](./panels) | `panels` | `default` | 12×6 |
| [Menü](./menue) | `menu` | `default` | 12×2 |
| [Spiegel](./spiegel) | `mirror` | `default` | 8×4 |
| [Gerätekarte](./geraetekarte) | `devicecard` | `default` | 12×7 |

## Detaillierte Optionen

Bislang formal erfasst (weitere folgen; alle Optionen stehen auf der jeweiligen Widget-Seite):

### Thermostat `thermostat`

| Option | Typ | Standard | |
| --- | --- | --- | --- |
| `actualDatapoint` | `datapoint` | `—` | Ist-Temperatur-DP |
| `showTitle` | `boolean` | `true` |  |
| `showIcon` | `boolean` | `true` |  |
| `showSetpoint` | `boolean` | `true` |  |
| `showActualTemp` | `boolean` | `true` |  |
| `showControls` | `boolean` | `true` |  |
| `showPresets` | `boolean` | `true` |  |
| `presets` | `number[]` | `[18,20,22,24]` |  |
| `icon` | `lucide-icon` | `Thermometer` |  |
| `iconSize` | `number(px)` | `20` |  |
| `titleAlign` | `left` · `center` · `right` | `left` |  |
| `decimals` | `number` | `global` |  |
| `minTemp` | `number` | `10` |  |
| `maxTemp` | `number` | `30` |  |
| `step` | `number` | `0.5` |  |
| `colorThresholds` | `[number,color][]` | `—` | färbt die Ist-Temperatur |

**Custom-Layout-Schlüssel** — Komponenten: `icon`, `dial`, `presets`, `status-icon`, `actual-line`, `btn-plus`, `btn-minus`, `btn-plus-round`, `btn-minus-round`, `battery-icon`, `reach-icon`, `status-badges` · Felder: `setpoint`, `actual`, `actualTemp`, `actualSlash`, `actualLine`, `status`, `battery`, `reach`

### Diagramm (Verteilung) `energiebilanz`

| Option | Typ | Standard | |
| --- | --- | --- | --- |
| `bars` | `EnergyBar[]` | `[]` | Gruppen — je Gruppe ein Balken bzw. Kreis |
| `bars[].title` | `string` | `—` | Titel über der Gruppe |
| `bars[].legendSide` | `left` · `right` · `top` · `below` | `below` | Legende dieser Gruppe |
| `bars[].entries` | `EnergyEntry[]` | `[]` | Einträge der Gruppe |
| `entries[].datapointId` | `datapoint` | `—` | Pflicht je Eintrag |
| `entries[].historyInstance` | `string` | `auto` | history/influxdb/sql/victoriametrics; leer = aus common.custom erkannt |
| `entries[].aggregate` | `last` · `delta` · `sum` · `average` · `max` · `min` | `last` | reduziert den Eintrag auf EINEN Wert im Zeitraum |
| `entries[].label` | `string` | `—` | Bezeichnung in der Legende |
| `entries[].icon` | `lucide-icon` | `—` |  |
| `entries[].color` | `color` | `Palette` |  |
| `entries[].unit` | `string` | `unit` | Einheit nur für diesen Eintrag |
| `entries[].decimals` | `number` | `decimals` |  |
| `chartStyle` | `bars` · `pie` · `donut` | `bars` |  |
| `barWidth` | `number(px)` | `46` | nur chartStyle bars |
| `pieSize` | `number(px)` | `160` | nur pie/donut |
| `unit` | `string` | `kWh` |  |
| `decimals` | `number` | `global` |  |
| `range` | `1h` · `6h` · `24h` · `7d` · `30d` · `custom` | `24h` | gemeinsames Fenster aller Einträge |
| `rangeCustomValue` | `number` | `24` | nur range custom |
| `rangeCustomUnit` | `h` · `d` | `h` | nur range custom |
| `visibleRanges` | `EChartTimeRange[]` | `alle Presets` | Auswahl des Frontend-Umschalters |
| `lockRange` | `boolean` | `false` | Umschalter im Frontend ausblenden |
| `showTitle` | `boolean` | `true` |  |
| `showBarTitles` | `boolean` | `true` | Titel je Gruppe |
| `showTotals` | `boolean` | `true` | Summe je Gruppe |
| `barTitleAlign` | `left` · `center` · `right` | `center` |  |
| `showPercent` | `boolean` | `true` | Prozent-Label im Segment |
| `showSegmentIcon` | `boolean` | `false` | Icon zusätzlich im Segment |
| `showOutsidePercent` | `boolean` | `true` | kleine Segmente außen anschreiben (pie/donut) |
| `showLegend` | `boolean` | `true` |  |
| `legendSide` | `left` · `right` · `top` · `below` | `je Gruppe` | gilt für alle Gruppen |
| `legendAlign` | `left` · `center` · `right` | `aus der Position` |  |
| `legendFormat` | `value` · `icon-value` · `label` · `label-value` · `icon-label-value` | `icon-value` |  |
| `icon` | `lucide-icon` | `PieChart` |  |
| `showIcon` | `boolean` | `true` |  |
| `iconSize` | `number(px)` | `18` |  |
| `titleAlign` | `left` · `center` · `right` | `left` |  |

### Menü `menu`

| Option | Typ | Standard | |
| --- | --- | --- | --- |
| `menuMode` | `section` · `tab` | `section` | Bereiche des Layouts bzw. Tabs des Bereichs |
| `hiddenItems` | `string[]` | `[]` | abgewählte Einträge (Slug oder ID) |
| `variant` | `hbar` · `pills` · `vlist` · `grid` | `hbar` |  |
| `indicatorStyle` | `text` · `underline` · `filled` · `pills` | `underline` | Aktiv-Stil; variant pills erzwingt pills |
| `align` | `start` · `center` · `end` | `start` | wirkt bei hbar und pills |
| `gridCols` | `number` | `3` | nur variant grid (1–12) |
| `gap` | `number(px)` | `6` |  |
| `iconSize` | `number(px)` | `18` |  |
| `showIcons` | `boolean` | `true` | Icons stammen aus Bereich/Tab, nicht aus dem Widget |
| `showLabels` | `boolean` | `true` |  |

### Spiegel `mirror`

| Option | Typ | Standard | |
| --- | --- | --- | --- |
| `targetWidgetId` | `string` | `—` | ID des Quell-Widgets; Inhalt, Titel und Werte kommen live von dort |
| `transparent` | `boolean` | `false` | Rahmen des Spiegels; beim Auswählen von der Quelle übernommen |
| `transparency` | `number` | `—` | wie transparent |
| `styleOverride` | `Record<string,string>` | `—` | wie transparent |

### Gerätekarte `devicecard`

| Option | Typ | Standard | |
| --- | --- | --- | --- |
| `datapoint` | `datapoint` | `—` | Grundlage der Platzhalter {{dp}} {{parent}} {{name}} der Kinder |
| `defId` | `string` | `neu` | geteilter Aufbau: gleiche defId = gleiche Kinder |

## Querschnitts-Optionen

Gelten für nahezu alle Widgets (außer reinen Layout-/Spezial-Widgets ohne Datenpunkt):

| Option | Typ | Standard | |
| --- | --- | --- | --- |
| `clickAction` | `ClickAction` | `{ kind: "none" }` | Klick/Tap-Aktion (Popup, Link, DP schreiben …) |
| `conditions` | `WidgetCondition[]` | `[]` | Bedingte Farb-/Sichtbarkeits-Styles |
| `badges` | `BadgeDef[]` | `[]` | Overlay-Indikatoren an der Kartenecke |
| `batteryDp` | `datapoint` | `—` | Batterie-Badge |
| `unreachDp` | `datapoint` | `—` | Erreichbarkeits-Badge |
| `popupTitle` | `string` | `—` | Titel im geöffneten Popup |
| `popupShowHistory` | `boolean` | `false` | History-Icon im Popup |
