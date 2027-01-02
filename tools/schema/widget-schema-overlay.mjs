// Hand-written layer on top of the generated widget schema.
//
// The generator reads types and defaults out of the source; what it cannot read
// is what an option MEANS. Everything a language model needs in prose lives
// here. Keep the descriptions short and factual — they are prompt tokens.
//
//   KEY_DESCRIPTIONS     → text for an option key, wherever that key appears
//   WIDGET_OPTION_NOTES  → per-widget description/enum for a key that exists
//   EXTRA_OPTIONS        → keys the readers cannot see (set indirectly, e.g.
//                          through a config panel or a helper module)
//   DROP_KEYS            → misreads: identifiers that are not option keys

/**
 * Description per option KEY NAME, applied to every widget that has that key.
 * Most keys repeat across widgets (showTitle, sortBy, filterRooms, …), so this is
 * where a single line of prose buys the most coverage. A per-widget entry in
 * WIDGET_OPTION_NOTES overrides it.
 */
export const KEY_DESCRIPTIONS = {
    showTitle: 'Titelzeile anzeigen.',
    showIcon: 'Icon anzeigen.',
    showValue: 'Wert anzeigen.',
    showUnit: 'Einheit hinter dem Wert anzeigen.',
    showLabel: 'Beschriftung neben dem Bedienelement anzeigen.',
    icon: 'Icon: Lucide-Name ("Lightbulb"), Iconify-ID ("mdi:garage") oder Datei eines installierten ioBroker-Icon-Adapters ("iob:<adapter>/<pfad>", z. B. "iob:icons-mfd-svg/light_light_dim_100.svg"; Endung "#original" behält die Farben einer SVG, "#tint" färbt ein einfarbiges PNG in der Icon-Farbe ein; sonst hat ein PNG seine eigenen Farben). Leer = Standard-Icon des Typs.',
    iconSize: 'Icongröße in px.',
    titleAlign: 'Ausrichtung des Titels: left, center oder right.',
    headerDivider:
        'Trennlinie unter der Kopfzeile (Listen, Müllabfuhr, Kalender). Standard an; false blendet sie aus, der Platz bleibt.',
    titlePosition: 'Position der Titelzeile im Widget.',
    contentPosition:
        'Position des Inhalts in der Karte als Zweibuchstaben-Code aus Zeile (t/c/b) und Spalte (l/c/r), z. B. "cc" = zentriert.',
    valueSize: 'Schriftgröße des Werts in px.',
    valueFontSize: 'Schriftgröße des Werts in px. 0 = automatisch.',
    decimals: 'Nachkommastellen. Ohne Angabe gilt die globale Einstellung.',
    numberFormat: 'Tausender-/Dezimaltrennzeichen. Ohne Angabe gilt die globale Einstellung.',
    unit: 'Einheit hinter dem Wert, z. B. "°C", "%", "kWh".',
    valueFactor: 'Rohwert wird mit diesem Faktor multipliziert, bevor er angezeigt wird.',
    valueOffset: 'Dieser Wert wird nach dem Faktor addiert.',
    valueAutoUnit:
        'Einheit automatisch anpassen: Wert und Einheit wandern nach der Umrechnung auf der Vorsilben-Leiter ' +
        '(ab 1000 eine Stufe höher, unter 1 eine tiefer: 850 Wh, 1,25 kWh, 3,4 MWh). Ausgangspunkt ist unit; ' +
        'erkannt werden Wh, W, VA, var, V, A, Hz, g, m, l, B (Schritt 1024) und bit/s, sonst bleibt alles. ' +
        'Nur Textanzeigen (Wert-Widget, Listen). Für "Wh unter 1000, sonst kWh" ohne Faktor: unit "Wh" + true. ' +
        'In einem Listeneintrag schaltet false die listenweite Einstellung ab.',
    valueAutoUnitDecimals:
        'Nur mit valueAutoUnit: Nachkommastellen, sobald der Wert über der kleinsten Einheit der Leiter steht ' +
        '(kWh, MWh …). Ohne Angabe gilt decimals — z. B. decimals 0 + valueAutoUnitDecimals 2 → "850 Wh", "1,25 kWh".',
    colorThresholds: 'Schwellenwerte, die den Wert je nach Höhe einfärben.',
    publishCount:
        'Inhalt in ioBroker veröffentlichen (#798): aura.0.lists.<widgetId>.count (Anzahl), .items (JSON-Array ' +
        'der angezeigten Zeilen: id, name, room, val, text, unit, lc; Statusübersicht zusätzlich category, ' +
        'severity, latched, since, snoozedUntil, hint), .text (Zeilen „Raum: Name (Wert)“) und .ts (letzte ' +
        'Änderung). Statusübersicht: .count zählt wie der Chip nur Zeilen mit hint: true — nicht zurückgestellte ' +
        '(„Später“) oder ignorierte. Der Adapter ' +
        'rechnet selbst, auch ohne offenen Browser — für Berichte per Skript (sendTo email/telegram). ' +
        'Freitextsuche und maxRows wirken nicht. Dynamische Liste: Mitglieder aus den gespeicherten entries. ' +
        'Statusübersicht: die Datenpunkte meldet das Widget beim ersten Öffnen nach dem Speichern.',
    publishFilter:
        'Filter der veröffentlichten Zeilen (nur mit publishCount): "all", "active", "inactive" oder die id eines ' +
        'filterPresets-Eintrags. Leer = der gespeicherte valueFilter. Unabhängig davon, was ein Betrachter im ' +
        'Widget umschaltet.',
    autoHeight:
        'Höhe automatisch an Inhalt anpassen: das Widget wird so hoch wie seine Zeilen/Einträge, gridPos.h wird ' +
        'dann ignoriert – auch als Kind einer Gruppe, die dann mitwächst. Nicht im Layout custom (Meldungen/Dynamische Liste: auch nicht count). Adapter-Logs: ' +
        'Höhe wächst bis visibleLimit Zeilen. HTML: das Dokument im iframe meldet seine Höhe selbst (auch bei ' +
        'htmlApi false), braucht eine Sandbox mit Skripten; hat Vorrang vor mobileHeight. Web-Komponente: nur wenn ihr ' +
        'Manifest size.autoHeight: true angibt (sonst wirkungslos) - Aura setzt dann autoHeight am Element und misst es.',
    autoHeightMobile:
        'Höhe nur im gestapelten Handy-/Tablet-Fluss an den Inhalt anpassen; im Desktop-Raster bleibt gridPos.h ' +
        '(z. B. Listen, die am PC zur Optik höher gezogen sind und auf dem Handy sonst Leerraum zeigen, #1053). ' +
        'Dieselben Typen/Layouts wie autoHeight; überflüssig, wenn autoHeight true ist. In einer Gruppe nur, ' +
        'wenn die Gruppe auf dem Handy stapelt (nicht keepGrid).',
    confirmAction: 'Vor dem Schalten eine Rückfrage anzeigen.',
    confirmText: 'Text der Rückfrage. Leer = Standardtext.',
    batteryDp: 'Datenpunkt für den Batteriestatus (Badge in der Ecke).',
    unreachDp: 'Datenpunkt für die Erreichbarkeit (Badge in der Ecke).',
    lockDp: 'Datenpunkt für die Kindersicherung (Badge in der Ecke).',
    windowDp:
        'Datenpunkt „Fenster offen“ (Badge in der Ecke), z. B. WINDOW_OPEN_REPORTING oder WINDOW_STATE des ' +
        'Thermostat-Kanals. Gedacht für thermostat, climate und shutter (Aussperrschutz). Zählt bei ' +
        'statusBadgesAlertOnly als Meldung.',
    windowOpenValues:
        'Kommagetrennte Werte von windowDp, die „offen“ bedeuten. Leer = true,1,2,open,tilted (gekippt zählt als offen).',
    reachTrueValues:
        'Kommagetrennte Werte von unreachDp, die den „true“-Zustand bedeuten (je nach reachMode nicht erreichbar ' +
        'bzw. erreichbar). Leer = true,1.',
    batteryLowValues:
        'Kommagetrennte Werte von batteryDp (batteryMode boolean), die „schwache Batterie“ bedeuten. Leer = true,1 ' +
        '(false,0, solange das ältere batteryInvert gesetzt ist).',
    batteryLowVoltage:
        'Schwelle in Volt für batteryMode voltage (z. B. HomeMatic OPERATING_VOLTAGE): bei diesem Wert oder ' +
        'darunter gilt die Batterie als schwach. Leer = 2.4 (2 x AA); HmIP-DLD mit 3 x AA: 3.6.',
    batteryColor: 'Farbe des Batterie-Badges bei schwacher Batterie. Leer = var(--badge-warn) (orange).',
    reachColor: 'Farbe des Erreichbarkeits-Badges bei „nicht erreichbar“. Leer = var(--badge-crit) (rot).',
    windowColor: 'Farbe des Fenster-Badges bei offenem Fenster. Leer = var(--badge-warn) (orange).',
    showStatusBadges: 'Batterie-/Erreichbarkeits-/Sperr-/Fenster-Badges und eigene statusItems anzeigen.',
    statusItems:
        'Eigene Status-Symbole in derselben Zeile wie batteryDp/windowDp (unten rechts): je ein Datenpunkt, ' +
        'Icon und Farbe für aktiv/inaktiv, optional action "toggle" = Klick aufs Symbol schreibt den Gegenwert ' +
        '(ohne die Kachel mitzuschalten). Beispiel: Bewegungsmelder-Sperre an einer Lampe. ' +
        'display "value" zeigt statt des Symbols den Wert als kleine Pille (decimals, unit oder text mit ' +
        '{dp}-Bindung, z. B. "{dp;round(0)} W"); activeValues ist dann eine Hervorhebungsregel, auch ' +
        'mit Vergleichen (">30", "<=5", "!=0"), leer = nie hervorgehoben. So steht ein Zahl-/Textwert in der ' +
        'Ecke von statusPosition, auch unten (die headerItems haben nur Plätze oben).',
    statusPosition:
        'Ecke der Statuszeile (Status-Badges und statusItems) in den Standard-Layouts: bottom-right (Standard), ' +
        'bottom-left, top-right, top-left. Im Layout custom steht die Zeile dort, wo die Zelle status-badges liegt; ' +
        'bei aircontrol, alarm, button, camera, gauge, evcc, calendar, trash, trashSchedule, map, html und universal ' +
        'sitzt sie immer auf der Karte, auch im Layout custom.',
    statusOnEdge:
        'Statuszeile in den Innenabstand der Karte schieben (an den Kartenrand), damit sie bei kleinen Kacheln ' +
        'keine Bedienelemente verdeckt (Schalter, Dimmer-Regler). Standard false = im Inhalt.',
    statusOrder:
        'Reihenfolge der Status-Symbole von links nach rechts: ids aus statusItems und die festen Schlüssel ' +
        'battery, reach, window, lock. Nicht genannte folgen dahinter (eigene vor festen). Leer = eigene zuerst.',
    statusBadgesAlertOnly:
        'Jeder Status-Badge erscheint nur, solange er selbst Alarm meldet (Batterie schwach, nicht erreichbar, ' +
        'Fenster offen); der Sperr-Badge entfällt. Wirkt nur mit showStatusBadges.',
    namePattern:
        'Namensvorlage mit den Platzhaltern <Raum> <Gerät> <DPName> <Name> <ID>; {{dpname}} / {{parentname}} / {{parent2name}} … = common.name des Datenpunkts bzw. der Objekte darüber (Kanal, Gerät).',
    deviceNames:
        'Eigene Anzeigenamen: Schlüssel = Geräte-ID (adapter.instanz.gerät, z. B. "hm-rpc.0.00109A498FCE8F") oder ' +
        'eine einzelne Datenpunkt-ID, Wert = Name. Ersetzt den erkannten Namen aller Zeilen des Geräts (Batterie, ' +
        'Fenster, offline) und gilt auch für Merkliste und Verlauf; namePattern/nameFilters laufen danach.',
    showRoom: 'Raum des Geräts mit anzeigen.',
    showCount: 'Anzahl-Chip in der Kopfzeile anzeigen.',
    rowDensity:
        'Zeilenabstand der Liste, unabhängig von der Schriftgröße: compact (wenig Innenabstand, für lange Listen), ' +
        'normal (Vorgabe) oder comfortable. Wirkt nur in den Layouts Standard und "compact".',

    // ── Kopfzeile, Werkzeugleiste, Tabellen ──────────────────────────────────
    showHeader: 'Kopfzeile anzeigen.',
    showSubtitle: 'Zweite Zeile unter dem Titel anzeigen.',
    showFilter: 'Filter-Schaltflächen anzeigen.',
    showSearch: 'Suchfeld anzeigen.',
    showControls: 'Bedienelemente anzeigen.',
    showSlider: 'Schieberegler anzeigen.',
    showLegend: 'Legende anzeigen.',
    showMinMax: 'Skalenanfang und -ende beschriften.',
    showScale:
        'Skala mit den Schrittwerten entlang der Reglerspur. Ersetzt die Min/Max-Beschriftung. ' +
        'Sitzt als eigene Zeile unter der Spur (gemessen: +16 px, in aura_measure eingerechnet).',
    scaleLabelEvery: 'Skala: nur jeden n-ten Schritt beschriften. Leer = so viele, wie die Breite hergibt.',
    scaleTicks: 'Skala: Striche zeichnen. Aus lässt nur die Zahlen stehen.',
    showDate: 'Datum anzeigen.',
    showId: 'Datenpunkt-Id statt/neben dem Namen anzeigen.',
    // showLastChange, lastChangePosition, lastChangeSource, lastChangeDatapoint: the
    // frame reads them for every widget, so their wording lives in UNIVERSAL_OPTIONS.
    striped: 'Zeilen abwechselnd einfärben.',
    compact: 'Dichtere Darstellung mit kleineren Zeilen.',
    sortable: 'Spalten per Klick auf die Kopfzeile sortierbar machen.',
    transparent: 'Kartenhintergrund weglassen.',
    readOnly: 'Nur anzeigen, nicht bedienbar.',
    autoRotate: 'Automatisch weiterblättern.',

    // ── Geometrie ────────────────────────────────────────────────────────────
    align: 'Horizontale Ausrichtung.',
    valign: 'Vertikale Ausrichtung.',
    gap: 'Abstand zwischen den Elementen in px.',
    orientation: 'Ausrichtung: vertical oder horizontal.',
    barSize: 'Größe des Balkens in Prozent der verfügbaren Fläche.',
    barStyle: 'Als Balken statt als Schieberegler darstellen.',
    sizeScale: 'Skaliert die gesamte Darstellung (1 = Normalgröße).',
    fontSize: 'Schriftgröße in px. 0 = automatisch.',
    dateFontSize: 'Schriftgröße des Datums in px. 0 = automatisch.',
    cardMinWidth: 'Kartenlayout: Mindestbreite einer Kachel in px.',
    cardTextWrap:
        'Kartenlayout: lange Werte umbrechen, auch mitten in langen Wörtern (true), statt sie einzeilig mit „…“ abzuschneiden (Standard). Die Kachel wird dadurch höher.',
    step: 'Schrittweite.',
    minValue: 'Kleinster Wert der Skala.',
    maxValue: 'Größter Wert der Skala.',
    color: 'Farbe des Bedienelements (CSS-Farbe oder var()).',
    zones: 'Farbzonen der Skala.',

    // ── Zustandsauswertung (Schalter, Dimmer, Zustandsbild) ──────────────────
    stateMode:
        '"boolean" wertet den Wert als wahr/falsch aus, "condition" vergleicht ihn mit stateOperator und stateValue.',
    stateOperator: 'Vergleichsoperator für stateMode "condition".',
    stateValue: 'Vergleichswert für stateMode "condition".',
    switchDp: 'Separater Ein/Aus-Datenpunkt neben dem Hauptwert.',
    statusDp:
        'Separater Rückmelde-Datenpunkt (Geräte mit getrenntem Befehl/Status, z. B. Tasmota cmnd/stat): angezeigt wird sein Wert, geschrieben wird weiter auf den Hauptdatenpunkt.',

    // ── Listen: Quelle, Filter, Sortierung ───────────────────────────────────
    entries: 'Die Zeilen der Liste.',
    entriesSource: '"manual" = die Einträge aus entries, "json" = aus dem JSON-Datenpunkt entriesDp.',
    entriesDp: 'JSON-Datenpunkt, der die Einträge liefert (bei entriesSource "json").',
    entriesLabelKey: 'Feldname im JSON, der die Beschriftung liefert.',
    entriesValueKey: 'Feldname im JSON, der den Wert liefert.',
    entriesColorKey: 'Feldname im JSON, der die Farbe liefert.',
    entriesIconKey: 'Feldname im JSON, der den Iconnamen liefert.',
    entriesImageKey: 'Feldname im JSON, der die Bild-URL liefert.',
    entryDisplay: 'Listenweite Darstellung der Zeilen; eine Zeile mit eigenem displayType ignoriert sie.',
    showSelect: 'Auswahlfeld zum Umschalten der Einträge anzeigen.',
    filterRooms: 'Auf diese Räume einschränken, kommagetrennte Raumnamen. Leer = alle.',
    filterFuncs: 'Auf diese Gewerke einschränken, kommagetrennte Namen. Leer = alle.',
    filterRoles: 'Auf diese ioBroker-Rollen einschränken, kommagetrennt. Leer = alle.',
    filterTypes: 'Auf diese Datentypen einschränken, kommagetrennt. Leer = alle.',
    filterAdapters: 'Auf diese Adapterinstanzen einschränken, z. B. "zigbee.0". Leer = alle.',
    filterEnums: 'Auf diese Aufzählungen einschränken — volle enum-Ids, kommagetrennt.',
    filterIdPattern: 'Nur Datenpunkte, deren Id dazu passt (Text oder /regex/).',
    filterRelevant: 'Nur Datenpunkte anzeigen, die als bedienbar/relevant erkannt wurden.',
    filterPresets: 'Eigene Filter-Schaltflächen über der Liste.',
    filterMode: 'Welche Einträge die Liste beim Öffnen zeigt.',
    excludeIds:
        'Diese Datenpunkt-Ids auslassen. Bei gesetztem Filter hier eintragen, was aus entries entfernt wird – sonst fügt der regelmäßige Abgleich es wieder hinzu.',
    excludeIdPatterns: 'Datenpunkte auslassen, deren Id dazu passt (Text oder /regex/, kommagetrennt).',
    sortBy: 'Sortierschlüssel: none, label, value oder "sub:<Feld>" für eine Zweitzeile.',
    sortBy2: 'Zweiter Sortierschlüssel bei Gleichstand.',
    sortOrder: 'Sortierrichtung: asc oder desc.',
    sortOrder2: 'Sortierrichtung des zweiten Schlüssels.',
    syncIntervalMin:
        'Abstand in Minuten, in dem der Adapter die gespeicherte Liste neu nach passenden Datenpunkten durchsucht und neue Treffer in die Konfiguration schreibt — auch ohne offenen Browser.',
    groupByRoom: 'Zeilen nach Raum gruppieren.',

    // ── Zeilen-Popup (Listen, Statusübersicht) ───────────────────────────────
    rowPopupTitle: 'Titel des Popups, das eine Zeile beim Antippen öffnet.',
    rowPopupWidth: 'Breite des Zeilen-Popups in px.',
    rowPopupHeight: 'Höhe des Zeilen-Popups in px.',
    rowPopupFullscreen: 'Zeilen-Popup füllt den ganzen Bildschirm; rowPopupWidth/rowPopupHeight entfallen.',
    rowPopupHideTitle: 'Titelzeile des Zeilen-Popups ausblenden.',
    rowPopupHideClose:
        'Schließen-X des Zeilen-Popups ausblenden. Im Vollbild dazu rowPopupAutoCloseSec setzen, sonst schließt nur Esc.',
    rowPopupBackdropDim: 'Abdunklung des Hintergrunds hinter dem Zeilen-Popup, 0–100.',
    rowPopupAutoCloseSec: 'Zeilen-Popup nach so vielen Sekunden schließen. 0 = nie.',
    rowPopupAutoCloseCountdown:
        'Ecke des Zeilen-Popups, in der die Sekunden bis zum Auto-Schließen herunterlaufen: off, top-left, top-right, bottom-left, bottom-right. Leer = View/Global.',

    // ── Verlauf / Diagramme ──────────────────────────────────────────────────
    historyInstance: 'History-Adapterinstanz, z. B. "history.0" oder "influxdb.0".',
    autoHistoryInstance: 'History-Instanz automatisch aus dem Datenpunkt bestimmen.',
    historyRange: 'Angezeigter Zeitraum.',
    historyRangeCustomValue: 'Länge des eigenen Zeitraums.',
    historyRangeCustomUnit:
        'Einheit des eigenen Zeitraums: m (Minuten), h (Stunden), d (Tage), w (Wochen), M (Kalendermonate), y (Kalenderjahre).',
    rangeChips:
        'Eigene Zeitraum-Chips im Frontend, ersetzen die eingebauten samt eigenem Zeitraum. Kürzel aus Zahl + Einheit (m = Minute, h, d, w, M = Monat, y = Jahr; Groß-/Kleinschreibung zählt) oder "total", optional mit eigener Beschriftung nach "=": ["1M", "3M=Quartal", "12M", "total"]. Monate und Jahre zählen nach dem Kalender. Steht der Standard-Zeitraum nicht in der Liste, startet das Diagramm mit dem ersten Eintrag. Leer = eingebaute Chips.',
    lockRange: 'Zeitraum-Umschalter ausblenden und den eingestellten Zeitraum festhalten.',
    rangeChipSize:
        'Größe der Zeitraum-Chips: "sm" (Standard, kompakt), "md", "lg" (Touch, z. B. Handy/Wandtablet). Unabhängig von navSize; größer = höhere Bedienzeile.',
    rangeChipPosition:
        'Position der Zeitraum-Chips: "top" (Standard, über dem Diagramm) oder "bottom" (darunter). Unabhängig von navPosition.',
    navSize:
        'Größe der Blätter-Leiste (‹ › ⇥ 📅): "sm" (Standard, kompakt), "md", "lg" (Touch). Unabhängig von rangeChipSize.',
    navPosition:
        'Position der Blätter-Leiste: "top" (Standard, über dem Diagramm) oder "bottom" (darunter). Stehen Chips und Leiste am selben Rand, teilen sie sich eine Zeile.',
    lineColor: 'Farbe der Linie.',
    avgColor: 'Farbe der Mittelwertlinie.',
    showAverage: 'Mittelwertlinie einzeichnen.',
    showAverageAsValue: 'Mittelwert zusätzlich als Zahl anzeigen.',
    showMinMaxAsValue: 'Kleinsten und größten Wert des gewählten Zeitraums als Zahl anzeigen (↓ min · ↑ max).',
    showGridLines: 'Gitternetz einzeichnen.',
    showYAxis: 'Y-Achse anzeigen.',
    showXAxis: 'X-Achse anzeigen.',
    yAxisCompact: 'Y-Achsenbeschriftung kürzen (1,2 k statt 1200).',

    // ── Chips (Karussell, Chips-Widget) ──────────────────────────────────────
    chips: 'Die einzelnen Chips.',
    chipStyle: 'Darstellung der Chips.',
    chipSize: 'Größe der Chips — Zahl in px oder eine benannte Stufe.',
    chipRadius: 'Eckenradius der Chips in px.',
    chipBgColor: 'Hintergrundfarbe der Chips.',
    chipTextColor: 'Textfarbe der Chips.',
    checkDp: 'Datenpunkt, dessen Wert bestimmt, welcher Chip als aktiv gilt.',

    // ── Sonstiges mit Mehrfachverwendung ─────────────────────────────────────
    refreshInterval: 'Neuladen alle n Sekunden. 0 = nie.',
    reloadOnWake: 'Nach dem Aufwachen des Geräts neu laden.',
    reloadDp:
        'Trigger-Datenpunkt: jedes Schreiben (auch derselbe Wert) lädt den Inhalt neu. Für Skripte, die ein Bild unter gleichem Namen ersetzen.',
    sandboxPreset: 'Sicherheitsstufe des eingebetteten Inhalts.',
    sandboxCustom: 'Eigene sandbox-Attribute, wenn sandboxPreset "custom" ist.',
    showActualTemp: 'Ist-Temperatur anzeigen.',
    bins: 'Die Tonnen mit Name, Farbe und Datenpunkt.',
};

/**
 * The circle-menu options every widget with a circle menu shares (#815): shutter, thermostat, enum as
 * `layout: 'circle'` or as the custom-grid component 'circle-menu' (#838), the room climate only as that component.
 */
const CIRCLE_NOTES = {
    circleDirection: {
        enum: ['auto', 'full', 'top', 'right', 'bottom', 'left'],
        description:
            'Nur Kreismenü — layout "circle" oder Custom-Komponente "circle-menu" (#815, #838): wohin sich das Kreismenü auffächert. "auto" = Vollkreis, wenn er ins Fenster passt, ' +
            'sonst der Halbkreis mit dem meisten Platz; "full" = Vollkreis; top/right/bottom/left = Halbkreis in diese Richtung.',
    },
    circleItemSize: {
        description:
            'Nur Kreismenü (layout "circle" oder Custom-Komponente "circle-menu"): Durchmesser der Kreismenü-Einträge in px (32–96, Standard 48).',
    },
    circleKeepOpen: {
        description:
            'Nur Kreismenü (layout "circle" oder Custom-Komponente "circle-menu"): Kreismenü bleibt nach einer Auswahl offen.',
    },
    circleTriggerSize: {
        description:
            'Nur Kreismenü (layout "circle" oder Custom-Komponente "circle-menu"): fester Durchmesser des runden Knopfs (geschlossenes Menü) in px, höchstens so groß wie das Widget; leer = füllt das Widget.',
    },
    circleShade: {
        description:
            'Nur Kreismenü (layout "circle" oder Custom-Komponente "circle-menu"): Seite hinter dem geöffneten Kreismenü abdunkeln (Standard an).',
    },
};

/** Per-widget prose for a key the generator already found. */
/**
 * Paging + linking options of the chart widgets (issue #871) — the same behaviour under each
 * widget's own keys (echart: echart-prefixed, chart/energiebilanz: plain).
 */
function navNotes(k) {
    return {
        [k.paging]: {
            description:
                'Blättern im Frontend (‹ › ⇥ + Datum). Schritt = Länge des aktiven Zeitraum-Chips (24 Std = Kalendertag, ' +
                '7 Tage = Woche, 1M = Kalendermonat); ein Chip-Wechsel behält das gewählte Datum. ⇥ springt auf den ' +
                'aktuellen Zeitraum, ein zweiter Klick darauf kehrt zum rollenden Zeitraum bis jetzt zurück. Bei ' +
                '„Gesamt" ist Blättern ausgegraut.',
        },
        [k.startOnCurrent]: {
            description: `Startet auf dem aktuellen Zeitraum (bei 24 Std: heute 00:00–24:00) statt auf dem rollenden. Setzt ${k.paging} voraus.`,
        },
        [k.anchor]: {
            type: 'string',
            enum: ['end', 'start'],
            default: 'end',
            description:
                'Was das gewählte Datum beim Blättern ist: "end" (Standard) = letzter Tag des Fensters (7 Tage bis zum Datum), ' +
                `"start" = erster Tag (7 Tage ab dem Datum). Setzt ${k.paging} voraus.`,
        },
        [k.group]: {
            type: 'string',
            default: '',
            description:
                `Kopplungsgruppe: Diagramme mit gleichem Namen teilen Zeitraum-Chip und Datum (nur das Datum: ${k.groupMode} "date") — blättert man in einem, ` +
                'blättern alle, auch über die Diagramm-Typen hinweg (echart, chart, energiebilanz). Nur im selben Browser; ' +
                `geräteübergreifend über ${k.dateDp}/${k.rangeDp}.`,
        },
        [k.groupMode]: {
            type: 'string',
            enum: ['all', 'date'],
            default: 'all',
            description:
                `Was die Kopplungsgruppe (${k.group}) teilt: "all" (Standard) = Zeitraum-Chip und Datum, "date" = nur das ` +
                'Datum — jedes Diagramm behält seinen eigenen Zeitraum und zeigt sein Fenster um das Datum der Gruppe ' +
                '(z. B. Stunden-Diagramm über 2 Tage neben Tages-Diagramm über 2 Wochen). Gilt für das Empfangen: ' +
                'ein Diagramm mit "date" übernimmt keinen fremden Chip.',
        },
        [k.dateDp]: {
            description:
                `Optionaler Datenpunkt für das Datum (lesen + schreiben, setzt ${k.paging} voraus). Werte: "YYYY-MM-DD" ` +
                `(Tag, nach ${k.anchor} eingeordnet), Zeitstempel in ms oder ISO-Zeit (Bezugszeitpunkt selbst), ` +
                'leer/0/"now" = rollend bis jetzt. Das Widget schreibt bei Bedienung zurück (Zahl-DP: ms, sonst YYYY-MM-DD).',
        },
        [k.endDp]: {
            description:
                `Optionaler Datenpunkt für das Ende eines freien Zeitraums (lesen + schreiben, setzt ${k.paging} und ` +
                `${k.dateDp} voraus, #931). Gesetzt = ${k.dateDp} ist der ERSTE gezeigte Tag (unabhängig von ` +
                `${k.anchor}), dieser DP der LETZTE: "YYYY-MM-DD" oder ms. Beide zusammen ergeben einen Zeitraum aus ` +
                'ganzen Tagen (max. 999), ◀/▶ blättern um seine Länge; beide leer = rollend. Das Widget schreibt bei ' +
                'jeder Bedienung (auch Chip/Pfeile) Anfang und Ende zurück.',
        },
        [k.freeRange]: {
            type: 'boolean',
            default: false,
            description:
                `Freier Zeitraum (#931, setzt ${k.paging} voraus, wirkungslos mit lockRange): Der Datum-Knopf öffnet ` +
                'die Felder Von und Bis statt eines einzelnen Tags. Der Zeitraum wird zu einem Chip aus ganzen Tagen ' +
                `(z. B. "20d"), ◀/▶ springen um seine Länge, ${k.group} gibt ihn wie einen Chip weiter.`,
        },
        [k.idleReset]: {
            type: 'number',
            default: 0,
            description:
                'Minuten ohne Bedienung der Seite (Zeiger, Tasten, Touch, Scrollen), nach denen das Diagramm auf den ' +
                `konfigurierten Zeitraum und das Startdatum zurückspringt (#932; mit ${k.startOnCurrent} = aktuelles ` +
                `Fenster, sonst rollend). Die Kopplungsgruppe ${k.group} folgt; Navigations-Datenpunkte werden dabei ` +
                'nicht geschrieben. 0 = nie. Für Wand-Tablets.',
        },
        [k.rangeDp]: {
            description:
                'Optionaler Datenpunkt für den Zeitraum (lesen + schreiben): Kürzel wie in rangeChips ("6h", "24h", "7d", ' +
                '"1M", "total"). Gleicher DP in mehreren Diagrammen koppelt sie geräteübergreifend.',
        },
        [k.commandDp]: {
            description:
                `Optionaler Befehls-Datenpunkt (nur lesen, setzt ${k.paging} voraus): "prev", "next", "today", "now" ` +
                '(auch -1/1). Jede Aktualisierung zählt, auch derselbe Wert; der Wert beim Laden wird ignoriert, ' +
                'das Widget setzt den DP nicht zurück.',
        },
    };
}
const PLAIN_NAV = {
    paging: 'dayNav',
    startOnCurrent: 'dayNavDefault',
    anchor: 'navAnchor',
    group: 'navGroup',
    groupMode: 'navGroupMode',
    dateDp: 'navDateDp',
    endDp: 'navEndDp',
    freeRange: 'navFreeRange',
    idleReset: 'navIdleReset',
    rangeDp: 'navRangeDp',
    commandDp: 'navCommandDp',
};

export const WIDGET_OPTION_NOTES = {
    chart: {
        ...navNotes(PLAIN_NAV),
    },
    // The shared wording says "Standard-Icon des Typs", which reads like "none" for a
    // section title — reported from use as a surprise "H2" symbol.
    header: {
        icon: {
            description:
                'Symbol vor dem Titel (Lucide-Name, Iconify-ID oder iob:<adapter>/<pfad>). Leer = das ' +
                'Standardsymbol der Überschrift: „H2“ (lucide Heading2), in jedem Stil. Ohne Symbol: ' +
                'showIcon: false.',
        },
        showIcon: {
            description:
                'Symbol vor dem Titel zeigen. Ohne eigenes icon ist das „H2“ (Heading2) — false blendet es aus.',
        },
    },
    group: {
        autoShrink: {
            description:
                'Die Gruppe schrumpft auf ihre sichtbaren Kinder, wenn eine Bedingung Kinder ausblendet ' +
                '(„ausblenden + nachrücken“). Aus = Höhe folgt allen Kindern.',
        },
        mobileLayout: {
            enum: ['stack', 'keep'],
            description:
                'Smartphone: "stack" (Standard) stapelt die Kinder untereinander, "keep" behält das Raster ' +
                'verkleinert bei.',
        },
    },
    jsontable: {
        footerRow: {
            description:
                'Letzte Datenzeile als Fußzeile (#938), z. B. eine Summenzeile Σ. Sie wird vor Suche, Sortierung und maxRows aus den Daten gelöst: bleibt immer unten, bleibt bei der Suche sichtbar, zählt im Trefferzähler nicht mit und ist nicht anklickbar. Spaltenformate gelten auch für sie. Erst ab 2 Datenzeilen. Standard false.',
        },
        footerBg: {
            description:
                'Hintergrund der Fußzeile (Hex, rgba(), CSS-Variable oder Hell/Dunkel-Paar). Standard var(--app-bg). Gewinnt über cellBg der Spalte; die Bezeichnungsspalte (firstColHeader) behält ihre Farben. Bei transparent ohne Hintergrund.',
        },
        footerColor: {
            description: 'Textfarbe der Fußzeile. Standard var(--text-primary). Gewinnt über cellColor der Spalte.',
        },
        footerBold: { description: 'Fußzeile fett. Standard true.' },
        footerItalic: { description: 'Fußzeile kursiv. Standard false.' },
        footerSticky: {
            description:
                'Fußzeile beim Scrollen am unteren Rand fixiert (Gegenstück zum Kopf). Standard true; wirkt nicht bei transparent.',
        },
        rowClickAction: {
            description:
                'Klick auf eine Tabellenzeile (#858). Nicht gesetzt = Zeilen nicht anklickbar; "auto" gilt hier als aus (die Zeilen haben keinen Datenpunkt). Ein ClickAction-Objekt, meist popup-html oder popup-view. Im Popup stehen die Felder der geklickten Zeile als Platzhalter: {{row_<feld>}} = Rohwert (Objekte als JSON), {{rowtext_<feld>}} = Text wie in der Tabelle (Format, Zuordnung, Präfix/Suffix) — auch für ausgeblendete Spalten; andere Zeichen als Buchstaben/Ziffern/_ im Feldnamen werden zu _. Ohne rowPopupTitle ist der Titel die erste sichtbare Zelle. Rezept json-protokoll-detail.',
        },
        sortRules: {
            description:
                'Sortier-Kette wie bei der statischen Liste, aber je Spalte: [{column, order?, mode?, empty?}]. column = JSON-Schlüssel (auch ausgeblendete Spalten). order asc (Standard) | desc. mode auto (Standard) | number | text | active | time (liest Zeitstempel, ISO und dd.MM.yyyy als Zeitpunkt). empty first | last (Standard: Zeilen ohne Wert ans Ende, in beiden Richtungen). Die erste Regel entscheidet, die weiteren bei Gleichstand. Gilt auch ohne sortable; mit sortable übernimmt ein Klick auf den Spaltenkopf die Führung, der dritte Klick kehrt zur Kette zurück.',
        },
        columns: {
            description:
                'Spalten-Definitionen (JsonColumnDef). Leer = alle Spalten aus den JSON-Daten in ihrer Reihenfolge. Pro Spalte sind auch Anzeigeformate möglich: valueFactor/valueOffset rechnen um, valueTimeFormat macht aus einem Zeitstempel ein Datum, decimals begrenzt die Nachkommastellen, numberFormat setzt das Tausendertrennzeichen (auch ohne decimals, dann mit den Nachkommastellen des Werts). Zuordnung: mapValues true + valueMap [{value, label?, icon?, color?}] zeigt bestimmte Werte als Icon (Iconify-Id) mit optionalem Text daneben, ohne Icon den Text statt des Werts, alles in color — z. B. Anrufart 1/2/3 als Telefon-Icons in Grün/Rot/Blau. value ist Text und trifft Zahlen ("1" = 1) und Booleans ("true"); nicht zugeordnete Werte erscheinen normal formatiert. Nicht in Bild- oder HTML-Spalten.',
        },
    },
    switch: {
        onValue: { description: 'Wert, der beim Einschalten geschrieben wird. Leer = true.' },
        offValue: { description: 'Wert, der beim Ausschalten geschrieben wird. Leer = false.' },
        controlMode: {
            enum: ['toggle', 'checkbox', 'icon', 'image', 'button'],
            description:
                '"toggle" = Schiebeschalter, "checkbox" = Kontrollkästchen (Häkchen bei AN), "icon" = klickbares Icon (onIcon/offIcon), "image" = klickbares Bild (onImage/offImage), "button" = beschrifteter Button (onText/offText, buttonOn…/buttonOff…-Farben). Checkbox, Schiebeschalter und Button (bei buttonSize 4) sind gleich hoch.',
        },
        onText: { description: 'Button-Modus: Beschriftung im eingeschalteten Zustand. Leer = AN.' },
        offText: { description: 'Button-Modus: Beschriftung im ausgeschalteten Zustand. Leer = AUS.' },
        buttonOnColor: { description: 'Button-Modus: Hintergrund im eingeschalteten Zustand. Leer = Akzentfarbe.' },
        buttonOffColor: { description: 'Button-Modus: Hintergrund im ausgeschalteten Zustand. Leer = Akzentfarbe.' },
        buttonOnTextColor: { description: 'Button-Modus: Textfarbe im eingeschalteten Zustand. Leer = weiß.' },
        buttonOffTextColor: { description: 'Button-Modus: Textfarbe im ausgeschalteten Zustand. Leer = weiß.' },
        buttonSize: { description: 'Button-Modus: Innenabstand in px (2–40, Standard 4); größer = höherer Button.' },
        onImage: {
            description: 'Bild-Modus: Bild im eingeschalteten Zustand (URL, aura-file:, Adapterpfad oder data:).',
        },
        offImage: { description: 'Bild-Modus: Bild im ausgeschalteten Zustand.' },
        controlIconSize: { description: 'Größe des Icons bzw. Bilds im Icon-/Bild-Modus in px.' },
        momentary: { description: 'Taster statt Schalter: schreibt an und nach momentaryDelay wieder aus.' },
        momentaryDelay: { description: 'Verzögerung des Tastermodus in ms.' },
        statusDp: { description: 'Separater Datenpunkt für die Rückmeldung, wenn der Schalt-DP nicht liest.' },
        onColor: { description: 'Farbe im eingeschalteten Zustand (CSS-Farbe oder var()).' },
        offColor: { description: 'Farbe im ausgeschalteten Zustand.' },
        onIcon: { description: 'Icon im eingeschalteten Zustand. Leer = wie icon.' },
        offIcon: { description: 'Icon im ausgeschalteten Zustand. Leer = wie icon.' },
    },
    thermostat: {
        confirmAction: {
            description:
                'Vor jeder Änderung der Solltemperatur (±, Voreinstellung, Rundskala, Kreismenü) eine Rückfrage mit dem ' +
                'Zielwert anzeigen (#977).',
        },
        actualDatapoint: { description: 'Datenpunkt der Ist-Temperatur (der Haupt-DP ist die Soll-Temperatur).' },
        statusDp: {
            description:
                'Rückmelde-Datenpunkt der Soll-Temperatur. Leer bei Haupt-DP "….MANU_MODE" (Homematic classic, meldet nie zurück) = ' +
                'automatisch der Geschwister-DP "SET_TEMPERATURE"; sonst leer = Haupt-DP.',
        },
        minTemp: { description: 'Untere Grenze der Soll-Temperatur.' },
        maxTemp: { description: 'Obere Grenze der Soll-Temperatur.' },
        step: { description: 'Schrittweite der Soll-Temperatur.' },
        primaryValue: {
            description:
                'Nur Rundskala (layout "dial") und Kreismenü (layout "circle" / Custom-Komponente "circle-menu"): welcher Wert groß in der Mitte steht — ' +
                '"setpoint" (Standard) oder "actual" (Ist-Temperatur groß, Sollwert klein darunter). Ohne Ist-Wert bzw. mit showActualTemp false bleibt der Sollwert groß; ' +
                'beim Ziehen an der Rundskala ist der Sollwert vorübergehend groß.',
        },
        ...CIRCLE_NOTES,
        circleIcon: {
            description:
                'Nur Kreismenü (layout "circle" oder Custom-Komponente "circle-menu"): Icon im runden Knopf (Iconify-Name). Leer = das Widget-Icon (icon), ohne beides ein Thermometer. ' +
                'Der Knopf zeigt darunter Soll- und Ist-Temperatur (showSetpoint/showActualTemp).',
        },
        circleOrder: {
            description:
                'Nur Kreismenü (layout "circle" oder Custom-Komponente "circle-menu"): Reihenfolge der Kreismenü-Einträge als Liste von Schlüsseln — "minus", "plus" und ' +
                '"preset-<Wert>" (z. B. "preset-21.5", Wert aus presets). Standard: minus, presets, plus. − und + nur mit showControls, ' +
                'Presets nur mit showPresets. − und + lassen das Menü offen und zeigen den Sollwert in der Mitte. Leer = Standard.',
        },
        circleHidden: {
            description:
                'Nur Kreismenü: Schlüssel (wie in circleOrder), die im Kreis NICHT erscheinen, z. B. ["minus","plus"] für nur die Schnellwahl. ' +
                'Leer = alle Einträge sichtbar.',
        },
        circleCenter: {
            description:
                'Nur Kreismenü: Sollwert in der Mitte des geöffneten Menüs (Standard true). false = dort nur das Schließen-Kreuz, ' +
                'z. B. wenn der Knopf den Sollwert ohnehin zeigt oder − und + ausgeblendet sind.',
        },
    },
    slider: {
        min: { description: 'Kleinster einstellbarer Wert.' },
        max: { description: 'Größter einstellbarer Wert.' },
        step: { description: 'Schrittweite.' },
        valueFactor: {
            description:
                'Umrechnung: Anzeige = Rohwert × Faktor + Offset. Anders als bei Wert-Anzeige/Gauge/Füllstand wirkt sie in BEIDE Richtungen — beim Bedienen wird zurückgerechnet (Rohwert = (Eingabe − Offset) ÷ Faktor). ' +
                'min, max, step, unit und die Skala gelten in der umgerechneten Einheit. ' +
                'Sekunden-Datenpunkt in Minuten bedienen: 0.016666666666666666 (1/60).',
        },
        valueOffset: {
            description:
                'Umrechnung: wird nach dem Faktor addiert, beim Schreiben wieder abgezogen. Nur zusammen mit valueFactor sinnvoll.',
        },
    },
    knob: {
        valueFactor: {
            description:
                'Umrechnung: Anzeige = Rohwert × Faktor + Offset. Anders als bei Wert-Anzeige/Gauge/Füllstand wirkt sie in BEIDE Richtungen — beim Bedienen wird zurückgerechnet (Rohwert = (Eingabe − Offset) ÷ Faktor). ' +
                'minValue, maxValue, step und unit gelten in der umgerechneten Einheit. ' +
                'Sekunden-Datenpunkt in Minuten bedienen: 0.016666666666666666 (1/60).',
        },
        valueOffset: {
            description:
                'Umrechnung: wird nach dem Faktor addiert, beim Schreiben wieder abgezogen. Nur zusammen mit valueFactor sinnvoll.',
        },
    },
    value: {
        htmlTemplate: {
            description:
                'HTML-Vorlage für die Wertanzeige. {dp} = der formatierte Wert des eigenen Datenpunkts ({dp}#feld bei JSON), {unit} und {color} wie im Widget, {adapter.0.id;round(1)} = Wert eines anderen Datenpunkts, {{ a + b }} = Ausdruck. Ein {value} gibt es nicht.',
        },
        valueTimeFormat: { description: 'Zeitstempel statt Zahl darstellen.' },
        periodValue: {
            type: 'string',
            enum: ['rate', 'today', 'yesterday', 'week', 'lastWeek', 'month', 'lastMonth', 'year', 'lastYear'],
            description:
                'Verbrauch aus Zählerstand (#1089): statt des Werts zeigt die Kachel, was der Zähler (datapoint) im Kalenderzeitraum ' +
                'gezählt hat — heute, gestern, diese/letzte Woche (ab Montag), diesen/letzten Monat, dieses/letztes Jahr; "rate" = ' +
                'Jetzt: was er in den letzten 15 Minuten gezählt hat, je Stunde (m³ → m³/h, kWh → kW, Wh → W). Gerechnet ' +
                'wie in Energiebilanz und Diagramm (consumption: Summe der Anstiege, ein Rücksprung auf 0 zählt nicht) aus der History; ' +
                'der Datenpunkt braucht einen History-Adapter. valueFactor gilt (Wh → kWh: 0.001), valueOffset nicht. Leer = aktueller Wert.',
        },
    },
    image: {
        imageUrl: {
            description:
                'Feste Bild-URL. Relative Pfade laufen über /webfs. Mit imageDatapoint zusammen das Standardbild: erscheint, wenn der Datenpunkt leer ist oder sein Bild nicht lädt.',
        },
        imageDatapoint: {
            description:
                'Datenpunkt, der die Bild-URL liefert; hat Vorrang vor imageUrl, solange er einen Wert hat. Jedes Schreiben lädt das Bild neu, auch mit unverändertem Wert.',
        },
        refreshInterval: { description: 'Neuladen alle n Sekunden (Bild-URL und Datenpunkt). 0 = nie.' },
    },
    iframe: {
        iframeUrlMode: { description: 'Woher die Adresse kommt: fest oder aus einem Datenpunkt.' },
        iframeUrl: { description: 'Eingebettete Adresse.' },
        iframeUrlDp: { description: 'Datenpunkt, der die Adresse liefert.' },
        useProxy: { description: 'Seite über /proxy?url= laden, wenn sie das Einbetten sonst verbietet.' },
        keepAlive: {
            description:
                'Seite beim Tab- und Bereichswechsel geladen lassen (Zustand bleibt). Aus: verborgen wird sie verworfen und beim Zurückkehren frisch geladen.',
        },
        sandbox: { description: 'Sandbox einschalten.' },
        iframeZoom: {
            description:
                'Zoomstufe der eingebetteten Seite in Prozent (25-400, Standard 100). Gilt auf allen Geräten. ' +
                'Unter 100 baut die Seite sich für eine breitere Fläche auf und wird verkleinert ins Widget ' +
                'gezeichnet - der Weg, eine Seite mit eigenen Umbruchpunkten in eine kleine Kachel zu bekommen.',
        },
        iframeZoomControls: {
            description:
                'Zoom-Tasten am Widget einblenden. Die dort eingestellte Stufe gilt nur auf dem Gerät, an dem ' +
                'sie gesetzt wurde, und schlägt iframeZoom dort. Bei interactionMode "action" kommt Zwei-Finger-' +
                'Zoom dazu; ein bedienbarer Inhalt behält die Berührung für sich, dort bleiben die Tasten der Weg.',
        },
        iframeSoundControl: {
            description:
                'Ton-Taste (an/aus) am Widget für Videos und Audio der eingebetteten Seite. Wirkt nur bei gleicher ' +
                'Herkunft: Seite über useProxy oder von Aura selbst (/webfs); eine fremde Seite bleibt unerreichbar, ' +
                'die Taste erscheint dann ausgegraut. Für einen direkten Video-Link useProxy einschalten.',
        },
        iframeMuted: {
            description:
                'Videos und Audio der Seite beim Laden stummschalten (gleiche Einschränkung wie iframeSoundControl). ' +
                'Zusammen mit iframeSoundControl am Gerät wieder einschaltbar.',
        },
    },
    clock: {
        display: {
            enum: ['time', 'date', 'both', 'custom'],
            description: 'Was die Uhr zeigt; "custom" nutzt customFormat.',
        },
        customFormat: {
            description: 'Eigene Formatvorlage, u. a. mit den Tokens ww (KW), SR/SS (Auf-/Untergang), CT (Ort).',
        },
        showCity: { description: 'Ort aus der ioBroker-Systemkonfiguration anzeigen.' },
        showSunrise: { description: 'Sonnenaufgang anzeigen.' },
        showSunset: { description: 'Sonnenuntergang anzeigen.' },
        showWeek: { description: 'Kalenderwoche anzeigen.' },
    },
    html: {
        htmlContent: { description: 'Fester HTML-Inhalt.' },
        htmlDatapoint: { description: 'Datenpunkt, der den HTML-Inhalt liefert.' },
        scrollable: {
            description:
                'Scrollbalken im HTML-Rahmen erlauben. true = an (Standard). Wirkungslos bei autoHeight: true - ' +
                'der Rahmen ist dann so hoch wie der Inhalt und scrollt nie.',
        },
        htmlApi: {
            description:
                'Stellt im HTML window.aura bereit: aura.setState(id, wert, ack?), aura.toggle(id), ' +
                'aura.getState(id), aura.subscribe(id, cb), aura.sendTo(ziel, befehl, daten) - alle liefern ' +
                'ein Promise. Damit schreibt ein Knopf im HTML einen Datenpunkt (Bindings lesen nur). ' +
                'Braucht eine Sandbox, die Skripte erlaubt (Voreinstellung). true = an (Standard).',
        },
    },
    webcomponent: {
        wcTag: {
            type: 'string',
            description:
                'Tag der ioBroker-Web-Komponente (Custom Element, z. B. "iob-flow-diagram"). Nur Komponenten, die ein ' +
                'installierter Adapter in io-package common.webComponents anbietet; ohne passende Komponente bleibt ' +
                'das Widget leer (im Editor steht ein Hinweis). Die Komponente liest und schreibt ihre Datenpunkte ' +
                'selbst - es gibt kein dp-Feld (nur wcValueDp für einen Wert, den sie bearbeitet). Bekannt (mit Aura getestet) und auch ohne Adapter wählbar: ' +
                '"iob-flow-diagram" (Fluss-Diagramm, Adapter flow ab 0.2.0, wcSettings.diagram = Objekt-ID unter ' +
                'flow.0.diagrams) und "iob-fullcalendar" (Kalender, Adapter fullcalendar ab 3.4.1, ' +
                'wcSettings.instance = Instanznummer z. B. "0", optional wcSettings.calendar = ' +
                'fullcalendar.0.Calendars.<id>, viewMode dayGridMonth|timeGridWeek|timeGridDay|listMonth), ' +
                '"iob-cameras-rtsp" (Livebild) und "iob-cameras-snapshot" (Standbild; beide Adapter cameras ab ' +
                '3.4.0, wcSettings.camera = State der Kamera z. B. cameras.0.cam1.running, width, rotate). ' +
                'Alle anderen Komponenten gelten als nicht getestet.',
        },
        wcAdapter: {
            type: 'string',
            description:
                'Adaptername der Komponente (ohne Instanz, z. B. "flow"). Entscheidet nur, wenn zwei Adapter ' +
                'denselben Tag anbieten; leer = der erste mit diesem Tag.',
        },
        wcSettings: {
            type: 'object',
            description:
                'Einstellungen der Komponente als { schlüssel: wert } - die Schlüssel legt das Manifest der ' +
                'Komponente fest (settings, JSON-Config-Teilmenge), nicht Aura. Nur Abweichungen vom Standard ' +
                'speichern; die Defaults des Manifests ergänzen den Rest, unbekannte Schlüssel fallen weg. ' +
                'Ein Text-Setting "title" wird bei jeder Komponente ignoriert (dafür gilt der Widget-Titel, ' +
                'showTitle bzw. wcTitleSource), beim Fluss-Diagramm zusätzlich "fullView" (Vollbild-Knopf des ' +
                'Rahmens).',
        },
        wcTitleSource: {
            type: 'string',
            enum: ['aura', 'component'],
            default: 'aura',
            description:
                'Woher der Titel in der Titelzeile kommt: "aura" = Widget-Titel; "component" = der Name, den die ' +
                'Komponente zur Laufzeit meldet (Ereignis iob-header, z. B. Kameraname aus dem Adapter) - meldet ' +
                'sie keinen, gilt der Widget-Titel. Die Komponente zeichnet nie einen eigenen Titel.',
        },
        wcIconSource: {
            type: 'string',
            enum: ['aura', 'component'],
            default: 'aura',
            description:
                'Woher das Icon der Titelzeile kommt: "aura" = options.icon; "component" = das Bild, das die ' +
                'Komponente meldet (iob-header), sonst das Bild ihres Manifests, sonst options.icon.',
        },
        wcClick: {
            type: 'string',
            enum: ['off', 'component'],
            description:
                'Ob die Komponente Klicks bekommt. "off" = nein (keine Klicks/Tasten); ein Klick gehört dem ' +
                'Widget, es gilt dessen clickAction wie bei jedem Widget (ohne clickAction passiert nichts). ' +
                '"component" = die Komponente bedient sich selbst (eigene Knöpfe, eigener Dialog - der erscheint ' +
                'im Popup des Widgets mit dessen Popup-Optionen); clickAction bleibt still. Standard (leer) = "off" ' +
                'für jede Komponente - interaktive Komponenten (Kalender, Fluss-Diagramm, Komponenten mit Knöpfen) ' +
                'brauchen "component".',
        },
        wcValueDp: {
            type: 'string',
            description:
                'Optional: Datapoint-ID für den Wert, den die Komponente bearbeitet (Eigenschaft value / Ereignis ' +
                'iob-change des Vertrags, z. B. ein Zeitplan, eine Liste, eine Farbe). Der State-Wert geht als value ' +
                'an das Element - JSON-Text als Objekt/Array (bei common.type json/object/array jede JSON-Zeichenkette, ' +
                'sonst nur Text mit JSON-Objekt/-Array); Zahlen und Booleans bleiben. Ändert der Nutzer den Wert in der ' +
                'Komponente, schreibt Aura ihn in den Datapoint (ack=false; Objekte/Arrays als JSON-Text). Nur für ' +
                'Komponenten, die im Manifest editsValue: true angeben - die übrigen lesen ihre Datenpunkte über ' +
                'wcSettings und brauchen ihn nicht. Leer = kein Wert. Kein JSON-Pfad; im Bearbeitungsmodus und bei schreibgeschützten ' +
                'States wird nichts geschrieben.',
        },
    },
    button: {
        buttonLabel: { description: 'Beschriftung der Taste. Leer = Widget-Titel.' },
        buttonColor: { description: 'Farbe der Beschriftung.' },
    },
    httpRequest: {
        url: { description: 'Aufgerufene Adresse. Ziele ohne CORS laufen über /proxy?url=.' },
        method: { description: 'HTTP-Methode.' },
    },
    mirror: {
        sizeFromSource: {
            description:
                'Widget-Spiegel "Größe wie Quelle": true = der Spiegel hat immer w und h der Quelle (eigene ' +
                'gridPos.w/h werden ignoriert, im Editor nicht separat skalierbar), Position bleibt die eigene. ' +
                'Größe also an der Quelle ändern. autoHeight hat Vorrang vor der Höhe. Nur auf Tab-Ebene, nicht ' +
                'als Kind einer Gruppe.',
        },
        autoHeightMobile: {
            description:
                'Widget-Spiegel: wie autoHeightMobile der Quelle, nur im Handy-/Tablet-Fluss. Leer = wie die ' +
                'Quelle, true/false = nur für den Spiegel an/aus.',
        },
        autoHeight: {
            description:
                'Widget-Spiegel: Höhe an den Inhalt der Quelle anpassen, wie autoHeight der Quelle (nur wenn deren ' +
                'Typ es kann). Leer = wie die Quelle, true/false = nur für den Spiegel an/aus – false lässt den ' +
                'Spiegel bei seinem gridPos.h, auch wenn die Quelle mitwächst. Nicht beim Tab-Spiegel.',
        },
        sourceKind: {
            description:
                'Was gespiegelt wird: leer = ein Widget (targetWidgetId), "tab" = ein ganzer Tab (targetTabId). ' +
                'Ein Tab-Spiegel zeigt den Tab live im eigenen Kasten; seine Höhe ist frei (h), Überhang scrollt.',
        },
        targetWidgetId: {
            description:
                'Id des Widgets, das hier gespiegelt wird (nur ohne sourceKind "tab"). ' +
                'Bedingungen, Marker und Klick-Aktion kommen von der Quelle, solange der Spiegel keine eigenen hat. ' +
                'Ebenso die Kopfzeile: showTitle, showIcon, icon, iconSize, iconColor, titleColor, titleSize, ' +
                'titleAlign, iconPlace, titleRow und headerItems folgen einzeln der Quelle, solange der Spiegel ' +
                'sie nicht selbst setzt (headerItems [] = keine). Die Quelle behält immer ihre eigenen.',
        },
        targetTabId: {
            description:
                'Id des Tabs, der hier gespiegelt wird (sourceKind "tab"). Nicht der eigene Tab, keine PIN-geschützten Tabs.',
        },
        tabFit: {
            description:
                'Tab-Spiegel: leer = auf die Kastenbreite skalieren (Entwurfsbreite tabWidth, Überhang scrollt), ' +
                '"contain" = so weit verkleinern, dass der ganze Tab ohne Scrollen hineinpasst (mittig), ' +
                '"none" = unskaliert in Kastengröße — ein schmaler Kasten zeigt dann die Handy-Ansicht des Tabs.',
        },
        tabWidth: {
            description:
                'Tab-Spiegel: Entwurfsbreite in px, auf die der Tab skaliert wird. Leer/0 = Breite, die seine Widgets belegen.',
        },
    },
    light: {
        colorMode: {
            description:
                'Über welche Datenpunkte die Farbe läuft: "hsv" (hueDp/saturationDp), "rgb" (rDp/gDp/bDp), ' +
                '"hex" (colorHexDp), "hm-color" (Homematic-Farbwert) oder "none" für ein Licht ohne Farbe.',
        },
        autoDetectDps: {
            type: 'boolean',
            description:
                'Datenpunkte beim Anzeigen erkennen: Schalten, Helligkeit, Farbe (mit colorMode) und Lichtwärme ' +
                'kommen aus dem Kanal des Haupt-Datenpunkts (Namen/Rollen wie beim type-detector: ON, SET, DIMMER, ' +
                'TEMPERATURE, RGB, HUE/SAT, HmIP-Kanäle). Die *Dp-Felder und colorMode werden dann ignoriert. Für ' +
                'EIN Popup, das eine Liste für jede Lampe öffnet: datapoint "{{dp}}", ein Licht-Widget, keine Varianten.',
        },
        brightnessDp: { description: 'Datenpunkt der Helligkeit.' },
        brightnessMin: {
            type: 'number',
            description:
                'Kleinster Helligkeitswert. Leer lassen = common.min von brightnessDp (zur Laufzeit gelesen, ' +
                'passt also auch in Popups mit {{parent}}), sonst 0. Eingetragen übersteuert den Datenpunkt.',
        },
        brightnessMax: {
            type: 'number',
            description: 'Größter Helligkeitswert. Leer lassen = common.max von brightnessDp, sonst 100.',
        },
        temperatureDp: { description: 'Datenpunkt der Farbtemperatur.' },
        ctMin: {
            type: 'number',
            description:
                'Wärmste Farbtemperatur (K). Leer lassen = common.min von temperatureDp (zur Laufzeit gelesen, ' +
                'ein Popup mit {{parent}} passt sich jeder Lampe an), sonst 2000. Eingetragen übersteuert den Datenpunkt.',
        },
        ctMax: {
            type: 'number',
            description: 'Kälteste Farbtemperatur (K). Leer lassen = common.max von temperatureDp, sonst 6500.',
        },
        satMax: { description: 'Größter Sättigungswert des Geräts.' },
        hmWhiteValue: { description: 'Homematic: Farbwert, der Weiß bedeutet.' },
        effectDp: { description: 'Datenpunkt für den Lichteffekt.' },
        effects: { description: 'Auswählbare Effekte.' },
        colorPresets: { description: 'Farbfelder der Palette.' },
        colorWheelStyle: { description: 'Darstellung des Farbwählers.' },
        activeTab: { description: 'Zuletzt geöffneter Reiter — wird vom Widget selbst gesetzt.' },
        showState: { description: 'Zustandstext neben dem Titel anzeigen.' },
        statusAlign: { description: 'Ausrichtung des Zustandstexts.' },
    },
    fill: {
        fillColor: {
            description:
                'Grundfarbe der Füllung in allen Layouts (#720). Leer = Akzentfarbe. Farbzonen, Abschnittsfarben ' +
                'der Grenzen, eine erreichte Grenze und die Warnfarbe malen darüber.',
        },
        valuePlacement: {
            description:
                'Nur Layout bar: outside (Standard) = Wert neben dem schmalen Balken, inside = Wert im Balken (#719). ' +
                'Bei inside ist der Balken barSize % der Breite (vertikal) bzw. Höhe (horizontal) breit statt einer ' +
                'festen Pille — gedacht für schmale Kacheln wie Tintenpatronen. Wirkt nur mit showValue. ' +
                'Gleiche Einstellung wie valuePlacement der progress-Zelle im universal-Widget.',
        },
        trackColor: {
            description: 'Nur Layout bar: Farbe der ungefüllten Fläche des Balkens (#720). Leer = Seitenhintergrund.',
        },
        valueFilledColor: {
            description:
                'Nur Layout bar mit valuePlacement inside: Schriftfarbe des Werts über dem gefüllten Teil (#720). ' +
                'Leer = weiß. Der Wert wechselt die Farbe genau an der Füllkante.',
        },
        valueEmptyColor: {
            description:
                'Nur Layout bar mit valuePlacement inside: Schriftfarbe des Werts über der ungefüllten Fläche (#720). ' +
                'Leer = Theme-Textfarbe.',
        },
        barSize: {
            description:
                'Balkenstärke 10–100. Layout bar mit Wert neben dem Balken: 8–32 px; mit valuePlacement inside: ' +
                'Prozent der Kachelbreite (vertikal) bzw. -höhe (horizontal). Übrige Layouts: Prozent des Widgets.',
        },
        limits: {
            description:
                'Verstellbare Grenzen auf der Skala (#613) — Ladelimit, Entladegrenze, Priorisierungsschwelle. ' +
                'Jede Grenze bringt einen eigenen Datenpunkt mit und kann im Dashboard gezogen werden; sie teilen ' +
                'die Skala in Abschnitte, die je ein Icon und eine Farbe tragen. Icon und bandColor einer Grenze ' +
                'gelten für den Abschnitt ÜBER ihr; der unterste Abschnitt nutzt baseIcon/baseBandColor. ' +
                'Abschnittsfarben gewinnen über colorZones. Nur in den Layouts default, battery und bar — ' +
                'segments, wave und custom haben keinen durchgehenden Balken und ignorieren die Grenzen.',
        },
        limitsEditable: {
            description: 'Hauptschalter: false macht alle Grenzen zur reinen Anzeige, unabhängig von limit.editable.',
        },
        limitCommitOnRelease: {
            description:
                'Datenpunkt erst beim Loslassen schreiben. false schreibt bei jeder Bewegung — nur für träge Ziele sinnvoll.',
        },
        limitClampNeighbours: {
            description: 'Eine gezogene Grenze darf die Grenzen unter und über ihr nicht überholen.',
        },
        baseIcon: {
            description:
                'Icon im untersten Abschnitt, also unter der niedrigsten Grenze. Der hat keine Grenze über sich, an der ein Icon hängen könnte.',
        },
        baseBandColor: { description: 'Farbe des untersten Abschnitts. Leer = normale Füllfarbe.' },
        segmentCount: {
            description:
                'Nur Layout segments: Anzahl der LED-Segmente (2–200, Standard 12) (#756, #765). Gilt unabhängig ' +
                'von der Kachelgröße — nur mit segmentAutoCount ist sie die Mindestanzahl und zugleich die Segmentgröße.',
        },
        segmentFillWidth: {
            description:
                'Nur Layout segments: Länge der Kachel ausfüllen (#765) — die segmentCount Segmente werden ' +
                'gleichmäßig über die ganze Breite (vertikal: Höhe) verteilt statt leere Ränder zu lassen.',
        },
        segmentAutoCount: {
            description:
                'Nur Layout segments mit segmentFillWidth: statt breiterer Segmente kommen weitere Segmente in ' +
                'der Größe von segmentCount dazu (#756) — die Anzahl hängt dann von Breite UND Höhe der Kachel ab, ' +
                'nie weniger als segmentCount, höchstens 200.',
        },
        segmentValuePosition: {
            type: 'string',
            enum: ['below', 'beside'],
            default: 'below',
            description:
                'Nur Layout segments: Wert unter (below, Standard) oder neben (beside, rechts) den Segmenten (#765).',
        },
        valueFontSize: {
            description:
                'Nur Layout segments: Schriftgröße des Werts in px (#765). Leer/0 = automatisch, wächst mit der Kachel.',
        },
        overActive: { description: 'Farbwechsel ab einer Schwelle einschalten.' },
        overThreshold: {
            description:
                'Prozent der Skala, ab dem die Warnfarbe gilt (100 = der Max-Wert). Der Rohwert zählt, nicht der begrenzte.',
        },
        overColor: { description: 'Farbe der Füllung ab der Schwelle. Überschreibt Füllfarbe und Farbzonen.' },
        chargeDatapoint: {
            description:
                'Datenpunkt „lädt gerade" (#671) — HmIP-Flag, Ladeschale, PV-Ladeleistung. Wird nur gelesen. ' +
                'Leer = kein Ladezustand. Zeigt ein Blitz-Icon unten rechts im Balken und kann zusätzlich einen ' +
                'Effekt auf der Füllung auslösen (chargeEffect).',
        },
        chargeCondition: {
            description:
                'Wann der Ladewert „lädt" bedeutet: true = wahr/1 (Standard), false = falsch/0, gt0 = größer 0 ' +
                '(Ladeleistung), lt0 = kleiner 0 (Einspeisung), eq = gleich chargeValue (Status-DP mit mehreren ' +
                'Werten, z. B. 1 = lädt, 2 = lädt nicht — true würde dort auch 2 als Laden werten). Ein Wert, der ' +
                'noch nicht da ist, gilt nie als Laden.',
        },
        chargeValue: {
            description:
                'Nur bei chargeCondition eq: der Wert, der „lädt" bedeutet. Zahlen werden als Zahl verglichen ' +
                '("1" = 1), sonst als Text ohne Groß-/Kleinschreibung. Leer = nie.',
        },
        chargeEffect: {
            description:
                'Effekt auf der Füllung, solange geladen wird: none (Standard), blink = die Füllung pulsiert, ' +
                'scan = Lauflicht, das über den gefüllten Teil hin und her wandert. Bei reduzierter Bewegung ' +
                '(Systemeinstellung) laufen beide nicht.',
        },
        showChargeIcon: { description: 'Icon anzeigen, solange geladen wird.' },
        chargeIcon: {
            description:
                'Icon, solange geladen wird — beliebiges Iconify-Icon (z. B. mdi:flash) oder Lucide-Name. Leer = mdi:flash.',
        },
        chargeColor: { description: 'Farbe von Blitz-Icon und Lauflicht.' },
        dischargeDatapoint: {
            description:
                'Datenpunkt „entlädt gerade“ (#691) — eigenes Flag oder dieselbe vorzeichenbehaftete Leistung ' +
                'wie chargeDatapoint (dann oben gt0, hier lt0). Wird nur gelesen. Leer = keine Entladeanzeige. ' +
                'Zeigt ein eigenes Icon unten rechts im Balken und kann einen eigenen Effekt auslösen ' +
                '(dischargeEffect). Lädt und entlädt zugleich: das Laden gewinnt den Effekt, beide Icons bleiben.',
        },
        dischargeCondition: {
            description:
                'Wann der Entladewert „entlädt“ bedeutet: lt0 = kleiner 0 (Standard, Entladeleistung), gt0, ' +
                'true = wahr/1, false = falsch/0, eq = gleich dischargeValue. Ein Wert, der noch nicht da ist, ' +
                'gilt nie als Entladen.',
        },
        dischargeValue: { description: 'Nur bei dischargeCondition eq: der Wert, der „entlädt" bedeutet.' },
        dischargeEffect: {
            description:
                'Effekt auf der Füllung, solange entladen wird: none (Standard), blink = die Füllung pulsiert, ' +
                'scan = Lauflicht in der Entladefarbe. Bei reduzierter Bewegung (Systemeinstellung) läuft keiner.',
        },
        showDischargeIcon: { description: 'Icon anzeigen, solange entladen wird.' },
        dischargeIcon: {
            description:
                'Icon, solange entladen wird — beliebiges Iconify-Icon oder Lucide-Name. Leer = mdi:battery-arrow-down.',
        },
        dischargeColor: { description: 'Farbe von Entlade-Icon und Lauflicht. Standard ist Orange (#f97316).' },
        connectedDatapoint: {
            description:
                'Datenpunkt „Verbindung" (#671). Wird nur gelesen. Leer = keine Verbindungsanzeige. Ein ' +
                'UNREACH-Datenpunkt meldet die Störung, nicht die Verbindung — dann connectedCondition auf false setzen.',
        },
        connectedCondition: {
            description:
                'Wann der Verbindungswert „verbunden" bedeutet: true (Standard), false, gt0, lt0 oder eq (= connectedValue).',
        },
        connectedValue: { description: 'Nur bei connectedCondition eq: der Wert, der „verbunden" bedeutet.' },
        showOfflineIcon: { description: 'Icon anzeigen, wenn die Verbindung fehlt.' },
        offlineIcon: {
            description: 'Icon bei fehlender Verbindung. Leer = mdi:wifi-off.',
        },
        offlineColor: { description: 'Farbe des Verbindungs-Icons.' },
        offlineDim: { description: 'Anzeige ausgrauen, wenn die Verbindung fehlt. Icon bleibt sichtbar.' },
    },
    gauge: {
        minValue: { description: 'Skalenanfang.' },
        maxValue: { description: 'Skalenende.' },
        minDatapoint: { description: 'Datenpunkt, der den Skalenanfang liefert (überschreibt minValue).' },
        maxDatapoint: { description: 'Datenpunkt, der das Skalenende liefert (überschreibt maxValue).' },
        pointer2Datapoint: { description: 'Zweiter Zeiger aus diesem Datenpunkt.' },
        pointer3Datapoint: { description: 'Dritter Zeiger aus diesem Datenpunkt.' },
        colorZones: { description: 'Farbige Zonen auf dem Bogen einschalten.' },
        dynamicMax: { description: 'Skalenende automatisch an den größten gesehenen Wert anpassen.' },
        strokeWidth: { description: 'Dicke des Bogens in px.' },
        showValueBadge: { description: 'Wert in einer Plakette statt frei anzeigen.' },
        zone1Max: { description: 'Obergrenze der ersten Farbzone.' },
        zone1Color: { description: 'Farbe der ersten Zone.' },
        zone2Max: { description: 'Obergrenze der zweiten Farbzone.' },
        zone2Color: { description: 'Farbe der zweiten Zone.' },
        zone3Color: { description: 'Farbe oberhalb von zone2Max.' },
        pointer1Color: { description: 'Farbe des ersten Zeigers.' },
        pointer1ZoneColor: { description: 'Ersten Zeiger in der Farbe seiner Zone zeichnen.' },
        pointer1Label: { description: 'Beschriftung des ersten Zeigers.' },
        pointer2Color: { description: 'Farbe des zweiten Zeigers.' },
        pointer2ZoneColor: { description: 'Zweiten Zeiger in der Farbe seiner Zone zeichnen.' },
        pointer2Label: { description: 'Beschriftung des zweiten Zeigers.' },
        pointer3Color: { description: 'Farbe des dritten Zeigers.' },
        pointer3ZoneColor: { description: 'Dritten Zeiger in der Farbe seiner Zone zeichnen.' },
        pointer3Label: { description: 'Beschriftung des dritten Zeigers.' },
    },
    shutter: {
        confirmAction: {
            description:
                'Vor jeder Fahrt (Auf/Zu, Regler, Voreinstellung, Kreismenü) und jeder Lamellenänderung eine Rückfrage ' +
                'mit dem Ziel ("Schließen", "40% geöffnet") anzeigen. Stopp fragt nie. Erzwingt Senden beim Loslassen (#977).',
        },
        controlMode: {
            enum: ['position', 'taster', 'move'],
            description:
                '"position" = Auf/Zu schreiben 100/0 auf den Haupt-DP (Prozentwert). "taster" = Auf/Zu pulsen je einen eigenen ' +
                'Boolean-DP (openDp/closeDp) mit true. "move" = ein Fahr-DP für beide Richtungen (moveDp, z. B. KNX DPT 1.008), ' +
                'Auf schreibt moveUpValue, Zu moveDownValue. In taster/move hält Stopp nur über stopDp an.',
        },
        openDp: { description: 'Nur controlMode "taster": Datenpunkt für "Auf", bekommt true.' },
        closeDp: { description: 'Nur controlMode "taster": Datenpunkt für "Zu", bekommt true.' },
        stopDp: { description: 'Datenpunkt für "Stopp".' },
        actualPositionDp: { description: 'Datenpunkt der Ist-Position, wenn er vom Soll-DP abweicht.' },
        invertPosition: { description: '0 % bedeutet offen statt geschlossen (HmIP, KNX, manche Zigbee-Aktoren).' },
        tiltDp: { description: 'Datenpunkt für die Lamellenstellung.' },
        actualTiltDp: { description: 'Datenpunkt der Ist-Lamellenstellung.' },
        activityDp: { description: 'Datenpunkt, der meldet, ob der Rollladen gerade fährt.' },
        directionDp: { description: 'Datenpunkt der Fahrtrichtung.' },
        sendOnRelease: { description: 'Position erst beim Loslassen des Reglers schreiben.' },
        showClosedPercent: { description: 'Prozentwert als "geschlossen" statt als "offen" lesen.' },
        positionLivePreview: { description: 'Position schon beim Ziehen des Reglers übernehmen.' },
        activityMovingValues: { description: 'Werte von activityDp, die "fährt gerade" bedeuten, kommagetrennt.' },
        tiltStep: { description: 'Schrittweite der Lamellen.' },
        tiltLabel: {
            description: 'Beschriftung der Lamellensteuerung. Leer = „Lamellen“ bzw. „Slats“ (Sprache des Frontends).',
        },
        tiltLivePreview: { description: 'Lamellenwert schon beim Ziehen übernehmen.' },
        tiltPlacement: {
            description:
                '"inline" zeigt die Lamellensteuerung im Widget, "popup" hinter einer Taste. Im layout "circle" gibt es nur Eintrag im Kreis (jeder Wert außer "off") oder "off".',
        },
        tiltControl: { description: 'Art der Lamellensteuerung bei tiltPlacement "inline".' },
        tiltSliderSide: { description: 'Auf welcher Seite der Lamellenregler steht: left oder right.' },
        tiltSliderWidth: { description: 'Breite des Lamellenreglers in px.' },
        showTiltValue: { description: 'Lamellenwert als Zahl anzeigen.' },
        reapplyTiltAfterMove: {
            description:
                'Lamellen nach einer vom Widget gestarteten Fahrt einmal erneut auf den gewünschten Winkel setzen; Fahrten von außen (Wandtaster, Logik) bleiben unberührt. Fahrtende: activityDp fällt ab; ohne activityDp, aber mit actualPositionDp, ' +
                'sobald die Ist-Position das Ziel (±2) meldet oder 8 s ruht (10 s ohne jede Meldung); sonst pauschal nach 3 s.',
        },
        buttonSize: { description: 'Größe der Auf/Stopp/Zu-Tasten in px.' },
        sliderHeight: { description: 'Höhe des Positionsreglers in px.' },
        positionPresets: {
            description:
                'Schnellwahl-Tasten mit festen Positionen (#745), z. B. [{ pos: 30, label: "Beschattung", tilt: 50 }]. ' +
                'pos liest sich wie die Anzeige (bei showClosedPercent also % geschlossen); tilt nur mit tiltDp, ' +
                'leer = Lamellen bleiben. Ohne pos (nur mit tiltDp) setzt die Taste nur die Lamellen; steht der Behang ' +
                'schon auf pos (mit actualPositionDp ±2 Punkte), wird ebenfalls nur tilt geschrieben. Sichtbar im Standard-Layout (eigene Zeile unter dem Regler) und im ' +
                'custom-Layout als Baustein "presets"; im Layout "circle" als Einträge des Kreismenüs; compact/minimal zeigen sie nicht.',
        },
        ...CIRCLE_NOTES,
        circleIcon: {
            description:
                'Nur Kreismenü (layout "circle" oder Custom-Komponente "circle-menu"): Icon im runden Knopf (Iconify-Name, z. B. "mdi:window-shutter"). Leer = das Widget-Icon (icon), ohne beides die Rollladen-Grafik.',
        },
        circleOrder: {
            description:
                'Nur Kreismenü (layout "circle" oder Custom-Komponente "circle-menu"): Reihenfolge der Kreismenü-Einträge als Liste von Schlüsseln — "up", "down", "stop", "tilt" und ' +
                '"preset-<i>" (i = Index in positionPresets ab 0). Unbekannte Schlüssel fallen weg, nicht genannte Einträge folgen ' +
                'in Standardreihenfolge (up, Presets, down, stop, tilt). Vollkreis: erster Eintrag oben, dann im Uhrzeigersinn; ' +
                'Halbkreis: von links nach rechts bzw. von oben nach unten. Leer = Standard.',
        },
        circleHidden: {
            description:
                'Nur Kreismenü: Schlüssel (wie in circleOrder), die im Kreis NICHT erscheinen, z. B. ["stop"] für nur Öffnen, ' +
                'Schnellwahl und Schließen. Leer = alle Einträge sichtbar.',
        },
    },
    dimmer: {
        valueFactor: {
            description:
                'Umrechnung: Anzeige = Rohwert × Faktor + Offset. Anders als bei Wert-Anzeige/Gauge/Füllstand wirkt sie in BEIDE Richtungen — beim Bedienen wird zurückgerechnet (Rohwert = (Eingabe − Offset) ÷ Faktor). ' +
                'Das Widget arbeitet immer in 0…100 % — auch der Ein/Aus-Knopf schreibt 0 bzw. 100 durch die ' +
                'Umrechnung. Datenpunkt mit 0…255: 0.39215686274509803 (100/255).',
        },
        valueOffset: {
            description:
                'Umrechnung: wird nach dem Faktor addiert, beim Schreiben wieder abgezogen. Nur zusammen mit valueFactor sinnvoll.',
        },
        controlMode: {
            enum: ['toggle', 'checkbox', 'icon'],
            description:
                'Ein/Aus-Bedienelement neben dem Regler: "toggle" = Schiebeschalter, "checkbox" = Kontrollkästchen, "icon" = klickbares Icon (onIcon/offIcon).',
        },
        controlIconSize: { description: 'Größe der Ein/Aus-Symbole in px.' },
        showToggle: { description: 'Ein/Aus-Schalter neben dem Regler anzeigen.' },
        sendOnRelease: { description: 'Helligkeit erst beim Loslassen des Reglers schreiben.' },
        onValue: { description: 'Wert, der beim Einschalten geschrieben wird.' },
        offValue: { description: 'Wert, der beim Ausschalten geschrieben wird.' },
        onColor: { description: 'Farbe im eingeschalteten Zustand.' },
        offColor: { description: 'Farbe im ausgeschalteten Zustand.' },
        onIcon: { description: 'Icon im eingeschalteten Zustand.' },
        offIcon: { description: 'Icon im ausgeschalteten Zustand.' },
    },
    stateimage: {
        trueType: { description: 'Woher die Darstellung für "wahr" kommt: Icon, Bild oder Text.' },
        trueIcon: { description: 'Icon für den wahren Zustand.' },
        trueColor: { description: 'Farbe für den wahren Zustand.' },
        trueBase64: { description: 'Eingebettetes Bild (data:-URL) für den wahren Zustand.' },
        trueLabel: {
            description: 'Beschriftung für den wahren Zustand. Leer = „Offen“ bzw. „Open“ (Sprache des Frontends).',
        },
        falseType: { description: 'Woher die Darstellung für "falsch" kommt: Icon, Bild oder Text.' },
        falseIcon: { description: 'Icon für den falschen Zustand.' },
        falseColor: { description: 'Farbe für den falschen Zustand.' },
        falseBase64: { description: 'Eingebettetes Bild (data:-URL) für den falschen Zustand.' },
        falseLabel: {
            description:
                'Beschriftung für den falschen Zustand. Leer = „Geschlossen“ bzw. „Closed“ (Sprache des Frontends).',
        },
    },
    // Layout "history" (Zuletzt gewechselt) reads the adapter's record of closed
    // hints instead of live datapoints: the options that judge a live value, draw
    // a live row or talk to the adapter's latch are dead there — and the history's
    // own options are dead everywhere else. `onlyLayouts` makes aura_validate say so.
    statusoverview: Object.fromEntries([
        ...['maxAgeDays', 'showReason', 'showDuration', 'showLifetime'].map((k) => [k, { onlyLayouts: ['history'] }]),
        ...[
            'catWindow',
            'catLight',
            'batteryThreshold',
            'includeLowbatBoolean',
            'batteryKinds',
            'batteryExtraPatterns',
            'alarmExtraPatterns',
            'windowExtraPatterns',
            'lightExtraPatterns',
            'catUpdate',
            'updateExtraPatterns',
            'batteryVoltThreshold',
            'batteryVoltThreshold1Cell',
            'lightRoleScope',
            'lightsOnlyFunction',
            'batteryTypeEnabled',
            'valueFilter',
            'categoryColors',
            'categoryBgColors',
            'contentAlign',
            'sortBy',
            'showSince',
            'sinceCategories',
            'rowActions',
            'latchBattery',
            'trackBatteryChanges',
            'latchUnreach',
            'latchAlarm',
            'latchRecheckDays',
            'latchSnoozeDays',
            'latchAutoClose',
            'latchConfirm',
            'latchIgnore',
            'latchActionColors',
            'showIgnored',
            'showOkCategories',
            'showAllClear',
            'allClearText',
        ].map((k) => [
            k,
            {
                onlyLayouts: [
                    'default',
                    'compact',
                    'table',
                    'twoline',
                    'columns',
                    'card',
                    'minimal',
                    'count',
                    'figure',
                ],
            },
        ]),
        [
            'markSnoozed',
            {
                onlyLayouts: ['twoline'],
                description:
                    'Mit „Später“ zurückgestellte Einträge kennzeichnen: Chip „später · bis <Datum>“ hinter dem ' +
                    'Namen, grauer Punkt (Standard false). Ohne die Option steht „zurückgestellt bis …“ nur im ' +
                    'Merk-Hinweis der zweiten Zeile. Braucht die Merkliste (latchBattery/latchUnreach/latchAlarm).',
            },
        ],
        [
            'categoryCount',
            {
                onlyLayouts: ['default', 'table', 'twoline'],
                description:
                    'Zahl neben einer Kategorie-Überschrift („Batterien 3“): "hints" (Standard) = Hinweise der ' +
                    'Kategorie, "devices" = überwachte Geräte der Kategorie, "both" = „3 / 10“. Überschriften gibt es ' +
                    'im Layout default sowie table/twoline ab zwei Kategorien. Dieselben Zahlen stehen als headerItems ' +
                    'bereit: source "widget" mit widgetValue "status:hints" | "status:devices" | ' +
                    '"status:<battery|window|light|unreach|alarm|update>:hints|devices", den Kurztext ' +
                    '"status:<kategorie>:summary" („5 Lichter an“, „2 offen“, bei 0 unsichtbar, Farbe nach Schwere) ' +
                    'und den Knopf: headerItem source "button" mit button "lightsOff" („Alle aus“, nur Layout columns mit lightTapOff, solange ' +
                    'Lichter an sind). Das Layout columns bekommt Kurztexte und Knopf beim Wählen einmal als ' +
                    'headerItems (Marker statusColumnsSeeded) – danach frei verschieb- und löschbar. Oder als Text-Platzhalter ' +
                    '{hints} {devices} {battery_hints} {battery_devices} … Zeigt ein headerItem "status:hints" bzw. {hints}, ' +
                    'entfällt der eigene Zähler-Chip (showCount) von selbst – nicht doppelt anlegen.',
            },
        ],
        [
            'batteryExtraPatterns',
            {
                description:
                    'Zusätzliche Batterie-Datenpunkte ohne Batterie-Rolle, z. B. über MQTT gespiegelte Shelly ' +
                    '(Text oder /regex/, kommagetrennt). Jeder Treffer zählt als Batterie, vor allen Rollen: Zahl oder ' +
                    'Text = Ladestand in % gegen batteryThreshold, boolesch = LOWBAT (true = schwach). Eng fassen – ' +
                    'ein Hausspeicher (SoC in %) würde sonst als schwache Batterie gemeldet. Wirkt nur mit catBattery.',
            },
        ],
        [
            'catUpdate',
            {
                description:
                    'Kategorie Firmware-Updates (Standard false - als einzige Kategorie aus, bis sie eingeschaltet ' +
                    'wird): Geräte mit wartendem Firmware-Update, Zeile „Update verfügbar“, „Wird übertragen“ oder „Update ' +
                    'läuft“. Erkannt nach Namen: FIRMWARE_UPDATE_STATE (HomeMatic IP, Text; das UPDATE_PENDING desselben ' +
                    'Kanals entfällt dann), boolesch UPDATE_PENDING (HomeMatic), update_available (zigbee2mqtt), ' +
                    'firmware (Shelly), upgradable (UniFi); Text update_state / update.state mit "available". ' +
                    'Andere Namen über updateExtraPatterns. Keine Merkliste, kein Verlauf.',
            },
        ],
        [
            'updateExtraPatterns',
            {
                description:
                    'Zusätzliche Firmware-Update-Datenpunkte, deren Name die Erkennung nicht kennt (Text oder ' +
                    '/regex/, kommagetrennt). Jeder Treffer zählt als Update-Hinweis: true/1 oder ein Text wie ' +
                    '"available" = Update verfügbar, "updating" = läuft, jeder andere Text = aktuell. Wirkt nur mit catUpdate.',
            },
        ],
        [
            'alarmExtraPatterns',
            {
                description:
                    'Zusätzliche Rauch-/Wasseralarm-Datenpunkte ohne Alarm-Rolle, z. B. ein über MQTT gespiegelter ' +
                    'Shelly Flood (Text oder /regex/, kommagetrennt). Jeder Treffer zählt als Alarm, vor allen ' +
                    'Rollen; ausgelöst bei true bzw. 1. Wirkt nur mit catAlarm.',
            },
        ],
        [
            'windowExtraPatterns',
            {
                description:
                    'Zusätzliche Fenster-/Tür-Kontakte ohne Fenster-Rolle, z. B. über MQTT gespiegelt (Text oder ' +
                    '/regex/, kommagetrennt). Jeder Treffer zählt als Fenster/Tür, vor allen Rollen; gelesen wie ' +
                    'jeder Kontakt: true/1/"open" = offen, 2/"tilted" = gekippt. Wirkt nur mit catWindow.',
            },
        ],
        [
            'lightExtraPatterns',
            {
                description:
                    'Zusätzliche Lampen ohne Licht-Rolle, z. B. über MQTT gespiegelt oder eine Steckdose mit ' +
                    'Stehlampe (Text oder /regex/, kommagetrennt). Jeder Treffer zählt als Licht, vor allen Rollen ' +
                    'und unabhängig von lightRoleScope: boolesch = an/aus, Zahl = Helligkeit (an ab 1 %). Wirkt nur ' +
                    'mit catLight.',
            },
        ],
        [
            'excludeIds',
            {
                description:
                    'Diese Datenpunkt-Ids nicht anzeigen (volle Ids). Im Editor über „Erkannte Datenpunkte“ per Haken ' +
                    'gepflegt; dort werden Alias und Original desselben Geräts als doppelt markiert. Gilt auch für die ' +
                    'Erkennung und Merkliste im Adapter.',
            },
        ],
        // Tiles and pills keep their own fixed arrangement (#1003).
        ['rowParts', { onlyLayouts: ['default', 'compact', 'table', 'twoline'] }],
        [
            'sortThen',
            {
                onlyLayouts: [
                    'default',
                    'compact',
                    'table',
                    'twoline',
                    'columns',
                    'card',
                    'minimal',
                    'count',
                    'figure',
                ],
                description:
                    'Zweite Sortierregel bei Gleichstand von sortBy: "name" (Standard), "room" oder "severity". ' +
                    'Typisch sortBy "severity" + sortThen "room": Dringendes oben, darunter nach Raum. Gleich sortBy ' +
                    '= wirkungslos; zuletzt entscheidet immer der Name.',
            },
        ],
        ['tableHeader', { onlyLayouts: ['table'], default: true }],
        [
            'lightTapOff',
            {
                onlyLayouts: ['columns'],
                default: true,
                description:
                    'Layout "columns": ein Tipp auf eine Licht-Zeile schaltet das Licht aus (Schalter false, ' +
                    'Dimmer 0); das headerItem source "button", button "lightsOff" (Knopf „Alle aus“, Beschriftung in text) schaltet alle ' +
                    'gefundenen Lichter aus, auch die von maxRows ausgeblendeten. Mit actionPin fragt „Alle aus“ ' +
                    'einmal, mit confirmAction kommt vorher eine Sicherheitsabfrage. false: Tippen öffnet das ' +
                    'Detail-Popup, der Knopf verschwindet.',
            },
        ],
        [
            'confirmAction',
            {
                onlyLayouts: ['columns'],
                default: false,
                description:
                    'Layout "columns": vor dem Ausschalten nachfragen – beim Tipp auf ein Licht und bei „Alle aus“ ' +
                    '(Standard false). Wirkt nur mit lightTapOff. Mit actionPin entfällt die Abfrage, die PIN ' +
                    'bestätigt schon.',
            },
        ],
        [
            'confirmText',
            {
                onlyLayouts: ['columns'],
                description: 'Frage der Sicherheitsabfrage (confirmAction); leer = die allgemeine.',
            },
        ],
        [
            'showIcon',
            {
                description:
                    'Kopfzeilen-Einstellung: Symbol vor dem Titel (Vorgabe an). Im Widget selbst zeichnen es nur ' +
                    'die Layouts "columns" und "figure", in der Größe iconSize.',
            },
        ],
        [
            'icon',
            {
                description:
                    'Kopfzeilen-Einstellung: eigenes Titelsymbol (Lucide-Name) der Layouts "columns" und "figure". ' +
                    'Vorgabe: Batterie, wenn nur die Kategorie Batterien an ist, sonst Glocke.',
            },
        ],
        // Read as `!== false`: the generator cannot see that default.
        [
            'lightIncludeDimmers',
            {
                onlyLayouts: [
                    'default',
                    'compact',
                    'table',
                    'twoline',
                    'columns',
                    'card',
                    'minimal',
                    'count',
                    'figure',
                ],
                default: true,
            },
        ],
        [
            'catBattery',
            {
                description:
                    'Kategorie Batterien (Vorgabe an): value.battery (Prozent) und LOWBAT/LOW_BAT. HomeMatic-LOWBAT ' +
                    'zählt nur bei OPERATING_VOLTAGE am Gerät, einem Batteriegerät-Modell aus der Batterie-Bibliothek ' +
                    '(klassisch: HM-Sec-SCo, HM-Sec-RHS, HM-Sec-SD-2 …) oder einem zugewiesenen Batterietyp — ' +
                    'Netz-Aktoren tragen ebenfalls LOWBAT. LOWBAT in Kanal 0 und 1 ergibt eine Zeile.',
            },
        ],
    ]),
    mediaplayer: {
        // Reported from use: set, accepted by the validator, and without any
        // effect — the player draws its own header and the editor does not even
        // offer the toggle. It is not a phantom either: in layout "custom" a
        // title cell honours it (CustomGridView). `onlyLayouts` says exactly
        // that, and aura_validate warns when the widget is on another layout.
        showTitle: {
            onlyLayouts: ['custom'],
            description:
                'Titelzeile anzeigen — wirkt NUR im Layout "custom" (Titelzelle). In "default" und ' +
                '"compact" zeichnet der Player seine eigene Kopfzeile und ignoriert die Option.',
        },
        titleDp: { description: 'Datenpunkt des Titels.' },
        marquee: {
            description:
                'Laufschrift: Titel und Untertitel (Interpret · Album), die nicht in die Zeile passen, laufen ' +
                'durch statt mit … abgeschnitten zu werden. Wirkt in "default", "compact", mobil und in den ' +
                'Bausteinen player/player-compact des Layouts "custom" — nicht in einzelnen Text-Feldzellen.',
        },
        artistDp: { description: 'Datenpunkt des Interpreten.' },
        albumDp: { description: 'Datenpunkt des Albums.' },
        coverDp: { description: 'Datenpunkt der Cover-URL. Relative Pfade laufen über /webfs.' },
        sourceDp: { description: 'Datenpunkt der Quelle/des Geräts.' },
        playStateDp: { description: 'Datenpunkt des Abspielzustands.' },
        playValue: { description: 'Wert von playStateDp, der "spielt" bedeutet.' },
        playDp: { description: 'Datenpunkt für Wiedergabe starten.' },
        pauseDp: { description: 'Datenpunkt für Pause.' },
        prevDp: { description: 'Datenpunkt für vorheriger Titel.' },
        nextDp: { description: 'Datenpunkt für nächster Titel.' },
        shuffleDp: {
            description:
                'Datenpunkt für Zufallswiedergabe. Boolean-Schalter wird umgeschaltet und als aktiv angezeigt, Button-Rolle bekommt nur true.',
        },
        repeatDp: {
            description:
                'Datenpunkt für Wiederholung. Mit common.states (z. B. aus/alle/eins) schaltet ein Klick zum nächsten Eintrag weiter; Boolean wird umgeschaltet, Button-Rolle bekommt nur true.',
        },
        modeStateDp: {
            description:
                'Nur für Player mit EINEM Modus-Datenpunkt für Zufall und Wiederholung (WiiM/Arylic loopmode; shuffleDp und ' +
                'repeatDp zeigen dann auf denselben DP, common.states nennt die Bedeutung): read-only Datenpunkt, in dem ' +
                'der Adapter den aktuellen Modus meldet. Leer, wenn der schreibbare Datenpunkt selbst aktualisiert wird.',
        },
        buttonSize: {
            description:
                'Durchmesser der Tasten Zurück, Weiter, Stop, Shuffle, Repeat und Mute in px (16–160). Leer = 28 px ' +
                '(mobil Zurück/Weiter/Stop 35). Für Touch etwa 44. Größere Tasten brauchen mehr Kartenhöhe.',
        },
        playButtonSize: {
            description:
                'Durchmesser der Play/Pause-Taste in px (16–160). Leer = 38 px, bei gesetztem buttonSize buttonSize + 10.',
        },
        showTime: {
            description:
                'Zeiten unter dem Fortschrittsbalken anzeigen. Standard true; im Layout compact und im Custom-Baustein ' +
                'progress nur mit Text-Datenpunkten, sonst true setzen (braucht ca. 14 px mehr Höhe). Ohne mediaProgressStrDp/mediaLengthStrDp ' +
                'werden sie aus mediaProgressDp/mediaLengthDp als mm:ss gebildet.',
        },
        volumeDp: { description: 'Datenpunkt der Lautstärke.' },
        volumeMin: { description: 'Kleinster Lautstärkewert des Geräts.' },
        volumeMax: { description: 'Größter Lautstärkewert des Geräts.' },
        volumeStep: { description: 'Schrittweite der Lautstärke.' },
        muteDp: { description: 'Datenpunkt für Stummschaltung.' },
        stopDp: {
            description:
                'Datenpunkt, der die Wiedergabe stoppt. Gesetzt zeigt das Widget eine Stop-Taste neben ' +
                'Play/Pause; showStop schaltet sie wieder ab.',
        },
        showStop: { description: 'Stop-Taste anzeigen (greift nur, wenn stopDp gesetzt ist).' },
        showVolumePresets: {
            description:
                'Zeile mit den Lautstärke-Schnellwahltasten 25/50/75/100 % unter dem Regler anzeigen ' +
                '(Standard true, nur mit sichtbarem Regler). false spart eine Zeile Höhe (#708).',
        },
        muteViaVolume: {
            description:
                'Stummschalten, indem die Lautstärke auf 0 gesetzt wird — für Geräte ohne schreibbaren ' +
                'Mute-Datenpunkt (Alexa). Neu immer als echter Boolean true; die Geräteerkennung hat ' +
                'früher den String "true" geschrieben, deshalb ist beides erlaubt.',
        },
        mediaProgressDp: { description: 'Datenpunkt der Abspielposition als Zahl (Sekunden oder Millisekunden).' },
        mediaLengthDp: { description: 'Datenpunkt der Titellänge als Zahl (Sekunden oder Millisekunden).' },
        mediaProgressStrDp: { description: 'Datenpunkt der Abspielposition als fertiger Text.' },
        mediaLengthStrDp: { description: 'Datenpunkt der Titellänge als fertiger Text.' },
    },
    climate: {
        showMinMaxAsValue: {
            description:
                'Kleinste und größte Ist-Temperatur des gewählten Zeitraums als Zahl unter dem Ist-Wert (↓ min · ↑ max). ' +
                'Braucht die Diagramm-Historie; im Custom-Layout als Feld "minmax" auch ohne diesen Schalter.',
        },
        targetDatapoint: { description: 'Datenpunkt der Soll-Temperatur.' },
        targetControl: {
            description:
                'Soll-Temperatur bedienbar machen (#838, braucht targetDatapoint): − / + neben dem Sollwert und die Schnellwahl ' +
                '(presets) im Standard-Layout; im Custom-Layout die Komponenten "btn-minus", "btn-plus", "presets" und ' +
                '"circle-menu" (Kreismenü wie beim Thermostat). Geschrieben wird in targetDatapoint, begrenzt auf minTemp…maxTemp im Raster step.',
        },
        showPresets: {
            description:
                'Nur mit targetControl: false = Schnellwahl aus (wie presets []). Der Editor schreibt stattdessen presets.',
        },
        minTemp: { description: 'Nur mit targetControl: untere Grenze der Soll-Temperatur (Standard 10).' },
        maxTemp: { description: 'Nur mit targetControl: obere Grenze der Soll-Temperatur (Standard 30).' },
        step: { description: 'Nur mit targetControl: Schrittweite von − / + (Standard 0.5).' },
        primaryValue: {
            description:
                'Nur Custom-Komponente "circle-menu": welcher Wert im Knopf groß steht — "setpoint" (Standard) oder "actual" (Ist-Temperatur groß, Sollwert klein darunter).',
        },
        presets: {
            description:
                'Nur mit targetControl: Schnellwahl-Temperaturen (Standard [18, 20, 22, 24]); [] = keine Schnellwahl. ' +
                'Erscheinen als Knopfreihe unter den Werten und als Einträge im Kreismenü.',
        },
        ...CIRCLE_NOTES,
        circleIcon: {
            description:
                'Nur Kreismenü (Custom-Komponente "circle-menu"): Icon im runden Knopf (Iconify-Name). Leer = das Widget-Icon. ' +
                'Der Knopf zeigt darunter Soll- und Ist-Temperatur.',
        },
        circleOrder: {
            description:
                'Nur Kreismenü: Reihenfolge der Einträge als Liste von Schlüsseln — "minus", "plus" und "preset-<Wert>" ' +
                '(Wert aus presets). Standard: minus, presets, plus. Leer = Standard.',
        },
        circleHidden: {
            description:
                'Nur Kreismenü: Schlüssel (wie in circleOrder), die im Kreis NICHT erscheinen. Leer = alle Einträge sichtbar.',
        },
        circleCenter: {
            description:
                'Nur Kreismenü: Sollwert in der Mitte des geöffneten Menüs (Standard true). false = dort nur das Schließen-Kreuz.',
        },
        humidityDatapoint: { description: 'Datenpunkt der Luftfeuchte.' },
        pressureDatapoint: { description: 'Datenpunkt des Luftdrucks.' },
        pressureDecimals: { description: 'Nachkommastellen des Luftdrucks.' },
        showTargetTemp: { description: 'Soll-Temperatur als Pille rechts oben anzeigen (nur mit targetDatapoint).' },
        showHumidity: { description: 'Zeile mit der Luftfeuchte anzeigen.' },
        showPressure: { description: 'Zeile mit dem Luftdruck anzeigen (nur mit pressureDatapoint).' },
        humidityUnit: { description: 'Einheit hinter der Luftfeuchte.' },
        pressureUnit: { description: 'Einheit hinter dem Luftdruck.' },
        humidityIcon: { description: 'Icon vor der Luftfeuchte (Lucide-Name), Vorgabe "Droplets".' },
        pressureIcon: { description: 'Icon vor dem Luftdruck (Lucide-Name), Vorgabe "Gauge".' },
        showComfort: { description: 'Komfortbereich hervorheben.' },
        showChart: {
            description:
                'Hauptschalter des Verlaufsdiagramms (braucht historyInstance). Der Editor zeigt ihn nicht eigens: ' +
                'Temperatur und Luftfeuchte beide aus (ohne weitere Werte mit inChart) speichert showChart false. ' +
                'Für "nur Feuchte" tempInChart false + humidityInChart true setzen, showChart weglassen.',
        },
        tempInChart: {
            description:
                'Ist-Temperatur (datapoint) als Flächenreihe im Verlaufsdiagramm zeichnen. false = Diagramm nur ' +
                'mit Luftfeuchte und/oder weiteren Werten; ist gar keine Reihe übrig, entfällt das Diagramm (#724).',
        },
        humidityInChart: {
            description:
                'Luftfeuchte (humidityDatapoint) als Linie im Verlaufsdiagramm zeichnen — unabhängig von ' +
                'showHumidity. Für die Luftfeuchte KEINEN Eintrag in metrics anlegen, sondern diesen Schalter nutzen (#724).',
        },
        humidityChartAxis: {
            description:
                'Achse der Feuchte-Reihe: "right" (Vorgabe, eigene Skala) oder "left" (mit der Temperatur). ' +
                'Ohne Temperatur-Reihe liegt sie immer links.',
        },
        humidityChartColor: { description: 'Linienfarbe der Feuchte-Reihe, Vorgabe #14b8a6.' },
        metrics: {
            description:
                'Weitere Messwerte der Kachel — CO₂, VOC, Taupunkt, Luftqualität, Helligkeit, Bewegung … (Issue #698). ' +
                'Jeder Eintrag bringt Datenpunkt, Beschriftung, Einheit, Farben und Diagramm-Reihe selbst mit, ' +
                'deshalb braucht ein neuer Messwert KEINE neue Option. Temperatur (datapoint), Soll-Temperatur, ' +
                'Luftfeuchte und Luftdruck bleiben in ihren eigenen Schlüsseln und gehören NICHT hier hinein. ' +
                'source "dewpoint", "absoluteHumidity" und "comfort" rechnen aus Ist-Temperatur und Luftfeuchte ' +
                'und brauchen keinen Datenpunkt; nur source "datapoint" kann mit inChart in den Verlauf.',
        },
        metricColumns: {
            description:
                'Spalten des Rasters unter den Hauptwerten, in dem die Einträge mit slot "grid" stehen. ' +
                '0 = eine umbrechende Reihe.',
        },
        showMetricLabels: {
            description: 'Beschriftung (label) vor dem Wert der weiteren Werte anzeigen. Aus = nur Icon und Zahl.',
        },
        showChartLegend: {
            description: 'Legende unter dem Diagramm, sobald ein weiterer Wert mit inChart gezeichnet wird.',
        },
    },
    camera: {
        streamUrlMode: { description: 'Woher die Stream-Adresse kommt: fest oder aus einem Datenpunkt.' },
        streamUrl: {
            description:
                'Feste Stream-Adresse. Typ nach Endung: .html/.htm = iframe, .mp4/.m4v/.webm/.mov/.ogv = Video-Clip (Ring Livestream.mp4), rtsp:// = Hinweis, sonst Bild/MJPEG.',
        },
        streamUrlDp: { description: 'Datenpunkt, der die Stream-Adresse liefert.' },
        refreshInterval: {
            description:
                'Bild alle n Sekunden neu laden (Snapshot-Kamera). 0 = Livestream. MJPEG-Adressen (.mjpeg/.mjpg, /mjpeg/, ?action=stream) laufen immer live, das Intervall wird dann ignoriert.',
        },
        streamTimeout: {
            description:
                'Stream nach so vielen Sekunden wieder schließen (nur bei wakeUpDp oder wakeUpMode onClick/onView). Meldet eine Player-Seite (eusec stream.html) "waiting" oder "playing", ruht der Timeout.',
        },
        videoRatio: { description: 'Seitenverhältnis des Bildes.' },
        fitMode: { description: 'Wie das Bild in die Kachel eingepasst wird.' },
        wakeUpDp: { description: 'Datenpunkt, der die Kamera aufweckt.' },
        wakeUpMode: {
            description:
                '"onClick" lädt den Stream erst beim Antippen, "onView" beim Sichtbarwerden, "auto" sofort. Mit wakeUpDp nur onClick/onView. Ohne wakeUpDp eignet sich onClick für Player, die die Kamera selbst starten (eusec), dann ohne Wartezeit.',
        },
        wakeUpDelay: {
            description: 'Wartezeit nach dem Aufwecken in Sekunden, bevor der Stream startet. Nur mit wakeUpDp.',
        },
        wakeUpReadyDp: {
            description:
                'Bereit-Signal statt fester Wartezeit: Der Stream startet beim ersten Update dieses Datenpunkts nach dem Wecken (höchstens 120 s Warten). Für Kameras, die erst aufzeichnen, z. B. Ring: wakeUpDp = ring.0.<id>.Livestream.request, wakeUpReadyDp = ring.0.<id>.Livestream.moment. Nur mit wakeUpDp; nie den Weck-DP selbst eintragen.',
        },
        showTimestamp: { description: 'Zeitstempel im Bild anzeigen.' },
        infoItems: { description: 'Zusätzliche Werte, die über dem Bild eingeblendet werden.' },
        cameraTemplate: { description: 'Vorlage für eine bekannte Kameramarke.' },
        talk: {
            description:
                'Gegensprechen (Türsprechstelle): Button "Annehmen"/"Auflegen" über dem Stream. Nur für go2rtc webrtc.html (iframe). Angenommen lädt den Stream mit media=…+microphone neu, sonst wird "microphone" aus der URL entfernt. Während des Gesprächs ruhen Stream-Timeout und Popup-Auto-Close. Braucht HTTPS für Aura und go2rtc.',
        },
        talkDp: {
            description:
                'Optional: true beim Annehmen, false beim Auflegen, Stream-Ende oder Schließen des Widgets/Popups (z. B. Gong der Klingel stoppen).',
        },
    },
    panels: {
        loop: { description: 'Nach dem letzten Panel wieder beim ersten beginnen.' },
        autoplay: { description: 'Automatisch weiterblättern.' },
        autoplayInterval: { description: 'Wartezeit beim automatischen Weiterblättern in Sekunden.' },
        showDots: { description: 'Punkte für die Panel-Auswahl anzeigen.' },
        showArrows: { description: 'Blätterpfeile anzeigen.' },
        activeDp: { description: 'Datenpunkt, der das aktive Panel spiegelt bzw. auswählt.' },
        activeDpBase: { description: 'Nummer des ersten Panels in activeDp: 0 oder 1.' },
        activeDpWrite: { description: 'Beim Blättern auch in activeDp schreiben.' },
        homeReturn: {
            description:
                'Nach homeReturnDelay Sekunden ohne Bedienung des Widgets zum Panel homeSlide wechseln. Wirkungslos bei autoplay.',
        },
        homeReturnDelay: { description: 'Sekunden ohne Bedienung bis zum Wechsel (homeReturn).' },
        homeSlide: { description: 'Ziel-Panel für homeReturn, 1 = erstes Panel (unabhängig von activeDpBase).' },
        swipeEdges: {
            description:
                'Schmale Wischränder links/rechts über bedienbaren eingebetteten Seiten (iFrame, HTML, Kamera, eCharts-Preset), nur auf Touch-Geräten. Aus: Dort kann nicht gewischt werden, dafür ist die Seite bis zum Rand bedienbar.',
        },
    },
    input: {
        valueFactor: {
            description:
                'Umrechnung: Anzeige = Rohwert × Faktor + Offset. Anders als bei Wert-Anzeige/Gauge/Füllstand wirkt sie in BEIDE Richtungen — beim Bedienen wird zurückgerechnet (Rohwert = (Eingabe − Offset) ÷ Faktor). ' +
                'Nur bei inputMode "number". min, max, step und unit gelten in der umgerechneten Einheit.',
        },
        valueOffset: {
            description:
                'Umrechnung: wird nach dem Faktor addiert, beim Schreiben wieder abgezogen. Nur zusammen mit valueFactor sinnvoll.',
        },
        inputMode: { description: '"number" für ein Zahlenfeld, sonst Text.' },
        multiline: { description: 'Mehrzeiliges Textfeld.' },
        placeholder: { description: 'Hinweistext im leeren Feld.' },
        submitMode: { description: '"submit" schreibt erst auf Knopfdruck, "live" bei jeder Eingabe.' },
        showSubmit: { description: 'Absende-Taste anzeigen.' },
        clearAfterSubmit: { description: 'Feld nach dem Absenden leeren.' },
        inputWidth: { description: 'Breite des Eingabefelds in px. 0 = volle Breite.' },
        textAlign: { description: 'Ausrichtung des eingegebenen Texts.' },
        fieldAlign: { description: 'Ausrichtung des Eingabefelds in der Kachel.' },
        unit: { description: 'Einheit rechts neben dem Eingabefeld, z. B. "°C". Leer = keine Einheit.' },
    },
    enum: {
        selectSize: {
            enum: ['sm', 'md', 'lg'],
            description:
                'Größe des Dropdowns: sm (Standard) ≈ 30 px hoch, md ≈ 38 px, lg ≈ 46 px. Schrift und Innenabstand wachsen mit, die Mindesthöhe des Widgets also auch.',
        },
        selectWidth: {
            type: 'number',
            description:
                'Feste Breite des Dropdowns in px. Ohne Angabe ist es so breit wie der aktuelle Eintrag und springt mit ihm.',
        },
        entries: {
            description:
                'Die Werteliste: je Eintrag value (als Text, wird beim Schreiben zu Zahl/Boolean, wenn er so aussieht) und label, ' +
                'optional color, render ("text" | "icon" | "image" | "html") mit icon (Iconify-Name) bzw. image und size. ' +
                'Nur bei entriesSource "manual" (Standard); bei "json" kommen die Einträge aus entriesDp.',
        },
        ...CIRCLE_NOTES,
        circleIcon: {
            description:
                'Nur Kreismenü — layout "circle" oder Custom-Komponente "circle-menu" (#815, #838): Icon im runden Knopf (Iconify-Name). Leer = Icon bzw. Bild des aktiven Eintrags, ' +
                'sonst das Widget-Icon. Die Einträge (entries) stehen in ihrer Listenreihenfolge im Kreis — mit icon/image als Bild, sonst als Text.',
        },
    },
    datepicker: {
        timeOnly: { description: 'Nur eine Uhrzeit statt eines Datums abfragen.' },
        showTime: { description: 'Zusätzlich zur Datumsauswahl eine Uhrzeit abfragen.' },
        showCurrentValue: { description: 'Aktuellen Wert des Datenpunkts anzeigen.' },
        inputFormat: { description: 'Format, in dem der Datenpunkt gelesen wird.' },
        inputPattern: { description: 'Eigene Lesevorlage, wenn inputFormat "custom" ist.' },
        outputFormat: { description: 'Format, in dem geschrieben wird.' },
        outputPattern: { description: 'Eigene Schreibvorlage, wenn outputFormat "custom" ist.' },
        fontSize: { type: 'number', default: 12, description: 'Schriftgröße der Eingabefelder in px. Leer = 12.' },
        textColor: { description: 'Textfarbe der Eingabefelder. Leer = Themefarbe.' },
        fieldAlign: {
            type: 'string',
            enum: ['left', 'center', 'right'],
            description:
                'Waagerechte Ausrichtung der Eingabefelder. Leer = je Darstellung (default links, compact rechts, card/minimal mittig). In compact nur wirksam bei showTitle=false.',
        },
    },
    messages: {
        severities: { description: 'Welche Dringlichkeitsstufen die Liste zeigt.' },
        maxEntries: { description: 'Höchstzahl angezeigter Meldungen.' },
        hours: { description: 'Nur Meldungen der letzten n Stunden zeigen. 0 = alle.' },
        unreadOnly: { description: 'Nur ungelesene Meldungen zeigen.' },
        groupByDay: { description: 'Meldungen nach Tag gruppieren.' },
        detailed: { description: 'Ausführliche Darstellung mit Quelle und Zeitstempel.' },
        showAck: { description: 'Taste zum Bestätigen anzeigen.' },
        allowClear: { description: 'Taste zum Leeren des Archivs anzeigen.' },
        layoutFilter: { description: 'Nur Meldungen dieses Layouts zeigen. Leer = alle.' },
    },
    slideshow: {
        folder: {
            description:
                'Absoluter Ordnerpfad auf dem Rechner des Adapters, z. B. "/media/usb/fotos". Muss unterhalb eines der ' +
                'freigegebenen Wurzelverzeichnisse der Instanz liegen (Instanzeinstellung fsRoots), sonst zeigt das Widget ' +
                '„nicht freigegeben“. Kein aura-file:-Präfix, kein Datenpunkt (dafür folderDp).',
        },
        folderDp: {
            type: 'string',
            description:
                'Optionaler Datenpunkt (String), dessen Wert den Ordnerpfad liefert – gleiche Regeln wie folder. ' +
                'Hat er einen nicht leeren Wert, gilt er statt folder; so wechselt ein Skript oder Timer das Album (#880). Leer = folder.',
        },
        recursive: { description: 'Unterordner mit einlesen (bis 6 Ebenen, höchstens 5000 Dateien).' },
        order: {
            default: 'random',
            description:
                'Reihenfolge. Im Layout "viewer" ist der Standard "dateDesc" (neueste zuerst). ' +
                '"random" = gemischt, jede Datei einmal pro Runde, keine Wiederholung an der Rundengrenze. ' +
                '"dateDesc"/"dateAsc" = nach Aufnahmedatum (EXIF bzw. mp4-Erstellzeit, sonst Dateidatum). "name" = Dateiname, Zahlen natürlich sortiert.',
        },
        intervalSec: {
            type: 'number',
            default: 10,
            description: 'Anzeigedauer je Bild in Sekunden (mindestens 2). Nicht im Layout "viewer" (kein Timer).',
        },
        transition: {
            default: 'fadeBlack',
            description:
                'Übergang. Im Layout "viewer" ist der Standard "none" (Blättern ohne Verzögerung). ' +
                '"fadeBlack" Schwarzblende (über die Hintergrundfarbe), "fade" Überblenden, "slide" Schieben, ' +
                '"pageTurn" Umblättern, "none" harter Schnitt. Bei prefers-reduced-motion werden "slide" und "pageTurn" zum Überblenden (gleiche Dauer); Blenden bleiben wie eingestellt.',
        },
        transitionMs: { type: 'number', default: 800, description: 'Dauer des Übergangs in ms (100–5000).' },
        fit: {
            default: 'contain',
            description: '"contain" = ganzes Bild mit Rand, "cover" = Fläche füllen, Ränder werden beschnitten.',
        },
        background: {
            default: '#000000',
            description: 'Farbe neben dem Bild (bei "contain") und für die Schwarzblende. Standard #000000.',
        },
        blurBackground: {
            description:
                'Bei fit "contain": das Bild unscharf und abgedunkelt als Füllung dahinter statt der Farbe (Fotorahmen-Look).',
        },
        showCaption: {
            description:
                'Beschriftung unten: "none", "name" (Dateiname), "date" (Aufnahmedatum) oder "nameDate". ' +
                'Im Layout "viewer" mit Uhrzeit (Sekunden) – Kameraaufnahmen eines Tages unterscheiden sich nur darin.',
        },
        rescanMin: {
            type: 'number',
            default: 30,
            description: 'Ordner alle N Minuten neu lesen, neue Fotos kommen ohne Neuladen dazu. Standard 30.',
        },
        includeVideos: { description: 'Auch Videos (mp4, m4v, webm, mov, ogv) zeigen. Aus = nur Bilder.' },
        videoMode: {
            description:
                '"full" = Video bis zum Ende, dann weiter; "interval" = nur intervalSec lang. Nicht im Layout "viewer": ' +
                'dort startet ein Video erst auf Tippen und bleibt am Ende stehen.',
        },
        videoSound: {
            description:
                'Videos mit Ton. Browser erlauben Ton erst nach dem ersten Tippen auf die Seite; bis dahin läuft das Video stumm ' +
                'mit Lautsprecher-Symbol. Während einer Ansage der Sprachausgabe ist das Video stumm.',
        },
        videoVolume: {
            type: 'number',
            default: 60,
            description: 'Lautstärke der Videos 0–100 (nur mit videoSound). Standard 60.',
        },
        controls: {
            description:
                'Bedienung: Wischen oder Tippen am linken/rechten Rand blättert, Tippen in die Mitte hält an. ' +
                'Für den Einsatz als Bildschirmschoner (Ruhezustand-Popup) auf false setzen — dort beendet jede Berührung ohnehin den Ruhezustand. ' +
                'Im Layout "viewer" startet/stoppt Tippen in die Mitte ein Video; die Pfeiltasten der Leiste bleiben auch mit false.',
        },
        navPosition: {
            type: 'string',
            enum: ['bottom', 'top'],
            default: 'bottom',
            description:
                'Nur Layout "viewer": Leiste mit den Pfeilen (links zurück, rechts vor), Zähler "12 / 57" und bei Videos ' +
                'Wiedergabe/Pause, ±10 s, Positionsregler, Zeit und Ton – unter ("bottom") oder über ("top") dem Bild. Die Leiste braucht etwa 34 px.',
        },
    },
    feed: {
        feeds: {
            description:
                'Die Feeds, zusammengeführt und nach Datum sortiert (gleicher Artikel aus zwei Feeds nur einmal). ' +
                'type "url" = RSS-/Atom-Adresse in url, der Aura-Server holt und cached sie (kein CORS-Problem); ' +
                'type "adapter" = Datenpunkt des ioBroker.rssfeed-Adapters in datapoint (z. B. "rssfeed.0.ntv", JSON {meta, articles}).',
        },
        maxItems: { type: 'number', default: 10, description: 'Höchstzahl angezeigter Artikel über alle Feeds.' },
        maxAgeHours: { description: 'Artikel älter als n Stunden ausblenden. 0 = aus; Artikel ohne Datum bleiben.' },
        refreshMin: {
            type: 'number',
            default: 15,
            description:
                'URL-Feeds alle n Minuten neu laden; zugleich die Cache-Dauer auf dem Server (min. 1). Adapter-Feeds kommen live.',
        },
        showImage: {
            description: 'Vorschaubild (media:thumbnail/content, enclosure, sonst erstes <img>). Nicht bei "ticker".',
        },
        showSummary: { description: 'Anriss als reiner Text unter dem Titel. Nicht bei "ticker".' },
        summaryLines: { type: 'number', default: 2, description: 'Zeilen des Anrisses, danach abgeschnitten.' },
        showDate: {
            default: 'relative',
            description: '"relative" = „vor 5 min“, "time" = Uhrzeit (an anderen Tagen mit Datum), "dateTime", "none".',
        },
        showSource: {
            type: 'boolean',
            description: 'Quelle (Name/Farbe des Feeds) an jedem Artikel. Leer = nur bei mehr als einem Feed.',
        },
        includeKeywords: {
            type: 'string',
            description:
                'Nur Artikel, deren Titel oder Anriss eines dieser Wörter enthält (Komma-getrennt, ohne Groß/Klein).',
        },
        excludeKeywords: {
            type: 'string',
            description: 'Artikel mit einem dieser Wörter in Titel oder Anriss ausblenden (Komma-getrennt).',
        },
        openMode: {
            default: 'auto',
            description:
                'Tippen auf einen Artikel: "auto" = Popup mit der Seite, wenn sie sich einbetten lässt (der Server prüft ' +
                'X-Frame-Options/frame-ancestors je Host vorab), sonst neuer Tab; "popup", "newTab", "none". Im Editor öffnet nichts.',
        },
        rotateSec: {
            type: 'number',
            default: 8,
            description: 'Nur Layout "single": Wechsel zur nächsten Meldung nach n Sekunden. Wischen blättert.',
        },
        tickerSpeed: {
            type: 'number',
            default: 60,
            description: 'Nur Layout "ticker": Laufgeschwindigkeit in px/s. Hover hält an.',
        },
        fontSize: {
            type: 'number',
            default: undefined,
            description:
                'Nur Layout "ticker": Textgröße der Laufschrift. Leer = Standard (wie Fließtext), 0 = automatisch ' +
                'nach Widget-Höhe (nie kleiner als Standard), n = n px (mal globaler Schriftskalierung).',
        },
        markNew: {
            description:
                'Punkt an Artikeln, die auf diesem Gerät noch nicht geöffnet wurden (localStorage je Widget); „N neu“ in der ' +
                'Titelzeile markiert alle gelesen. Beim ersten Laden eines Feeds ist nichts neu.',
        },
        speakNew: {
            description:
                'Neu eintreffende Artikel über die Sprachausgabe ansagen („Neue Meldung: …“), höchstens drei auf einmal, ' +
                'nur bei sichtbarer Seite, nie beim ersten Laden. Mehrere Tabs/Widgets mit demselben Artikel sagen ihn einmal.',
        },
        speakButton: {
            description: 'Lautsprecher-Knopf in der Titelzeile liest die ersten speakCount Schlagzeilen vor.',
        },
        speakCount: { type: 'number', default: 5, description: 'Wie viele Schlagzeilen der Vorlese-Knopf liest.' },
        imageProxy: {
            default: 'auto',
            description:
                'Vorschaubilder: "auto" = direkt, über Aura (/proxy) bei http-Bild auf https-Dashboard oder wenn das direkte ' +
                'Laden scheitert (Hotlink-Sperre, Gerät ohne Internet); "always" = immer über Aura; "off" = nur direkt.',
        },
    },
    announcements: {
        scope: {
            description:
                'Welche Ansage-Regeln (Admin → Ansagen, aura.0.config.announcements) die Liste zeigt: "own" (Standard) = nur die auf diesem ' +
                'Gerät im Widget angelegten; "device" = zusätzlich die Admin-Regeln, die auf diesem Gerät sprechen — die nur testen, nicht ändern.',
        },
        allowCreate: { description: 'Zeile „+ Neue Ansage“: Regeln im Dashboard anlegen. Standard an.' },
        allowEdit: {
            description: 'Stift (Bearbeiten-Popup) und An/Aus-Schalter an den Regeln dieses Geräts. Standard an.',
        },
        allowDelete: { description: 'Löschen im Bearbeiten-Popup. Standard an.' },
        allowOtherDevices: {
            description:
                'Im Popup auch andere Geräte als Ziel wählbar. Standard aus: eine im Dashboard angelegte Regel sagt nur auf dem Gerät an, das sie ' +
                'angelegt hat — geräteübergreifende Ansagen bleiben Admin-Sache. Der Adapter ändert nur Regeln, deren owner das anfragende Gerät ist.',
        },
        showSummary: { description: 'Zweite Zeile je Regel: Auslöser, Zeitfenster, Wochentage, Sperre.' },
        triggers: {
            description:
                'Auslöser zur Auswahl: [{ dp, name }] — Datenpunkte mit Klarnamen ("Haustürklingel"), aus denen der Haushalt im Popup wählt, statt eine ' +
                'Datenpunkt-ID zu suchen. Leer = freie Datenpunkt-Auswahl.',
        },
    },
    automation: {
        kinds: {
            description:
                'Welche Arten die Schaltzentrale listet: Teilmenge von ["timer", "countdown", "script"]. "script" = die unter scripts freigegebenen Skripte. Leer/fehlt = alle — auch Arten, die später dazukommen.',
        },
        groupBy: {
            description:
                '"kind" (Standard) = nach Art, "room" = nach Raum-Aufzählung des geschalteten Datenpunkts (oder seines Geräts), ' +
                '"location" = nach Tab/Popup, auf dem das Widget liegt, "none" = eine Liste.',
        },
        filterMode: {
            description:
                'Filter beim Öffnen: "all" (Standard) oder "active" (eingeschaltete Zeitschaltuhren, laufende/pausierte Countdowns).',
        },
        showFilter: { description: 'Filterchips „Alle“ / „Aktiv“ über der Liste.' },
        showKindIcon: {
            description:
                'Symbol der Art (Uhr, Sanduhr, Skript) vor jeder Zeile (Standard an). Geschützte Einträge zeigen ihr Schloss immer.',
        },
        showTargetState: {
            description:
                'Aktueller Wert des geschalteten Datenpunkts rechts in der Zeile (Standard an, Zeitschaltuhren und Countdowns): Punkt + "Ein"/"Aus", ' +
                'bei Zahlen Wert mit Einheit bzw. Text aus common.states, bei mehreren Zielen "2/3 ein"; Hand, wenn nach der letzten Schaltung von Hand geändert.',
        },
        showLastRun: {
            description:
                'Letzte Schaltung einer Zeitschaltuhr in der zweiten Zeile ("✓ 20:12 → Aus", Standard an). Quelle: timers.<key>.lastRun bzw. .lastSkip.',
        },
        showNextRun: {
            description:
                'Nächste Schaltung einer Zeitschaltuhr in der zweiten Zeile ("→ morgen 08:28 → Aus", Standard an). Quelle: timers.<key>.nextRun. ' +
                'Aus = nur „Aus“ / „Pausiert bis …“, solange die Uhr nicht läuft.',
        },
        showRunReason: {
            description:
                'Grund hinter letzter/nächster Schaltung ("· Ende Zeitraum", "· Bedingung geändert", "· Urlaub", Standard an). Aus = nur Zeit und Wert.',
        },
        showLocation: {
            description: 'Ort des Widgets (Tab, Popup, Gerätekarte) in der zweiten Zeile; antippen springt zum Tab.',
        },
        allowPause: {
            description:
                '⋯ je Zeitschaltuhr (nächste Schaltung überspringen, pausieren bis …) und „Alle pausieren“ (bis Zeitpunkt oder bis auf Weiteres). ' +
                'Schreibt timers.<key>.skipNext / .pausedUntil bzw. automations.pauseUntil / .pauseAll; Countdowns laufen weiter. Aus = nur Ein/Aus.',
        },
        showUnpublished: {
            description:
                'Zeitschaltuhren/Countdowns, deren Widget noch nie angezeigt wurde, ausgegraut mitlisten — der Adapter kennt sie erst nach dem ersten Anzeigen und schaltet sie bis dahin nicht.',
        },
        scripts: {
            description:
                'Skripte des javascript-Adapters, die DIESES Widget listet: [{ id: "script.js.…", name? }] — Zeile mit Ein/Aus-Schalter, name ersetzt den Objektnamen. ' +
                '„Alle pausieren“ stoppt die laufenden Skripte aller Schaltzentralen und startet danach genau diese wieder. Leer/fehlt = keine Skripte.',
        },
        allowAdd: {
            description:
                'Standard aus. An: „+“ über der Liste legt Zeitschaltuhren und Countdowns ohne eigenes Widget an (gespeichert in aura.0.config.automations, ' +
                'Ort „ohne Widget“); der Stift an diesen Zeilen öffnet sie zum Bearbeiten oder Löschen. Nicht über das MCP anlegbar.',
        },
    },
    scenes: {
        allowEdit: {
            description:
                'Szenen auch zur Laufzeit im Dashboard anlegen und bearbeiten: Zeile „+ Neue Szene“ und ⋯ an den in Aura angelegten Szenen ' +
                '(Name, Geräte, Werte, Ausschalten, löschen). Aus: Szenen werden nur im Bearbeiten-Dialog des Widgets („Szenen verwalten“) gepflegt. ' +
                'Schutz vor fremdem Zugriff über den PIN von Bereich/Tab.',
        },
        showDeviceCount: { description: 'Anzahl der Geräte je Szene rechts in der Zeile (nur Layout "default").' },
        showForeignScenes: {
            description:
                'Auch Szenen zeigen, die im Admin des Szenen-Adapters angelegt wurden — die lassen sich nur schalten, ' +
                'nicht bearbeiten. Aus = nur die im Dashboard angelegten (scene.0.aura.*).',
        },
        sceneDps: {
            description:
                'Liste von Mustern: welche Datenpunkte „Gerät hinzufügen“ im Dashboard (allowEdit) anbietet. ' +
                'Ohne * gilt der Eintrag samt allem darunter ("hm-rpc.0" = ganze Instanz, "zigbee.0.0x1234" = ein Gerät); ' +
                '* = beliebige Zeichen inkl. Punkt ("*.STATE", "0_userdata.0.licht*"). Leer/fehlt = alle. ' +
                'Gilt nicht für „Szenen verwalten“ im Bearbeiten-Dialog; vorhandene Szenen-Mitglieder bleiben.',
        },
    },
    historytable: {
        historyInstance: {
            description:
                'History-Adapterinstanz, z. B. "history.0", "sql.0", "influxdb.0" oder "victoriametrics.0". Leer = erste im Datenpunkt aktivierte Instanz.',
        },
        historyMode: {
            type: 'string',
            enum: ['count', 'range'],
            default: 'count',
            description:
                '"count" = die letzten historyCount Werte, "range" = alle Werte des Zeitraums historyRange (höchstens 2000, dann die neuesten).',
        },
        historyCount: {
            type: 'number',
            default: 20,
            description: 'Anzahl Zeilen bei historyMode "count" (1–500). Bestimmt die Höhe des Widgets.',
        },
        historyRange: {
            description:
                'Zeitraum bei historyMode "range". "custom" = historyRangeCustomValue × historyRangeCustomUnit.',
        },
        timeColumns: {
            type: 'string',
            enum: ['combined', 'split'],
            default: 'combined',
            description: '"combined" = eine Spalte Datum + Uhrzeit, "split" = getrennte Spalten Datum | Uhrzeit.',
        },
        dateFormat: { description: 'Datumsmuster, Platzhalter dd MM yyyy yy EE EEEE MMMM ww. Leer = "dd.MM.yyyy".' },
        timeFormat: { description: 'Zeitmuster, Platzhalter HH hh mm ss. Leer = "HH:mm:ss".' },
        sortOrder: {
            type: 'string',
            enum: ['desc', 'asc'],
            default: 'desc',
            description: '"desc" = neueste Zeile oben (Standard), "asc" = älteste oben.',
        },
        hideDuplicates: {
            description:
                'Aufeinanderfolgende gleiche Werte zu einer Zeile zusammenfassen (die erste, also der Zeitpunkt des Wechsels). Für Schaltzustände.',
        },
        historyInterval: {
            type: 'number',
            enum: [60000, 300000, 900000, 1800000, 3600000, 10800000, 21600000, 43200000, 86400000],
            description:
                'Raster in ms: eine Zeile je Zeitschritt, ab lokaler Mitternacht gezählt (1800000 = 08:00, 08:30 …). Leer = Rohwerte. Bei historyMode "count" ist historyCount die Zahl der Zeitschritte, bei "range" alle Schritte des Zeitraums. timeFormat-Standard wird "HH:mm".',
        },
        historyAggregate: {
            type: 'string',
            enum: ['last', 'average', 'min', 'max', 'total'],
            default: 'last',
            description:
                'Wert je Rasterzeile (nur mit historyInterval): "last" = der zum Zeitpunkt der Zeile geltende Wert (alle Typen, auch Schaltzustände/Texte), "average"/"min"/"max"/"total" = Aggregation des History-Adapters über den Zeitschritt (nur Zahlen).',
        },
        valueLabels: {
            description:
                'Werttexte "0=Aus; 1=An" (true/false gelten als 1/0). Leer = Texte aus common.states des Datenpunkts.',
        },
        decimals: { description: 'Nachkommastellen. Ohne Angabe: ganze Zahlen ohne, sonst die globale Einstellung.' },
        colTimeLabel: { description: 'Titel der Zeitspalte (bzw. Uhrzeit bei "split"). Leer = Übersetzung.' },
        colDateLabel: { description: 'Titel der Datumsspalte bei timeColumns "split". Leer = Übersetzung.' },
        colValueLabel: { description: 'Titel der Wertspalte. Leer = Übersetzung.' },
        columns: {
            description:
                'Spalten-Optionen (HistoryColumnDef) je key "date" (nur bei timeColumns "split"), "time", "value": hidden, order (kleiner = weiter links), width (px), align, wrap (Zeilenumbruch), cellBg/cellColor, prefix/suffix (nur um echte Werte); nur "value": valueTimeFormat/valueTimePattern zeigt einen gespeicherten Zeitstempel als Datum. Leer = Zeitspalte(n) links, Wert rechts. Titel bleiben in colDateLabel/colTimeLabel/colValueLabel, Zahlenformat in decimals/numberFormat/unit.',
        },
        sortRules: {
            description:
                'Sortier-Kette wie bei der JSON-Tabelle: [{column, order?, mode?, empty?}], column = "time" (Zeitpunkt, auch hinter der Datumsspalte) | "value" (Rohwert). order asc (Standard) | desc, mode auto | number | text | active | time. Die erste Regel entscheidet, sortOrder (neueste/älteste oben) bei Gleichstand. Gilt erst nach dem Schnitt auf die letzten historyCount Werte.',
        },
        sortable: {
            description:
                'Klick auf einen Spaltentitel sortiert nach dieser Spalte (auf/ab/zurück zur Kette); Datum und Uhrzeit sortieren beide nach dem Zeitpunkt.',
        },
        fontSize: { type: 'number', default: 12, description: 'Schriftgröße der Tabelle in px.' },
        showHeader: { description: 'Zeile mit den Spaltentiteln anzeigen.' },
    },
    adapterstatus: {
        fontSize: {
            type: 'number',
            description:
                'Schriftgröße der Instanzliste in px (8–32) für Name, Version, Status, Zusammenfassung, Filter-Pillen und Suche; Nebentexte folgen mit 0,833em. Nicht gesetzt = 12 px mal globaler Schriftskalierung. Der Titel bleibt unberührt.',
        },
        buttonSize: {
            type: 'number',
            default: 14,
            description:
                'Symbolgröße der Neustart- und Update-Schaltflächen in px (10–48); der Innenabstand wächst mit (30 %), damit die Touchfläche auf Tablets größer wird.',
        },
    },
    adapterlogs: {
        levels: {
            description:
                'Beim Start aktive Schweregrade, wie in ioBroker: "silly", "debug", "info", "warn", "error". Standard: info, warn, error.',
        },
        adapterFilter: {
            description:
                'Instanz-Vorfilter im Backend, kommagetrennt: "aura, admin" = alle Instanzen dieser Adapter, "aura.0" = genau diese Instanz. Leer = alle.',
        },
        defaultQuery: {
            description:
                'Vorbelegung des Suchfelds (Teilstring in Meldung oder Quelle, ohne Groß/Klein; mehrere Begriffe mit "|" oder-verknüpft, z. B. "Beschattung | Beleuchtung"). Das Widget startet gefiltert; der Betrachter kann den Text im Suchfeld ändern oder leeren.',
        },
        fontSize: {
            type: 'number',
            default: 10,
            description:
                'Schriftgröße der Logtabelle in px (8–24) für Quelle, Zeitstempel, Typ und Nachricht; die Typ-Plakette folgt mit 0,9em.',
        },
    },
    weather: {
        dataSource: { description: '"online" holt die Daten selbst, "adapter" liest sie aus adapterLocationPath.' },
        adapterLocationPath: { description: 'Objektpfad eines Wetteradapters, z. B. "daswetter.0.NextHours".' },
        latitude: { description: 'Breitengrad. Leer = Ort aus der ioBroker-Systemkonfiguration.' },
        longitude: { description: 'Längengrad. Leer = Ort aus der ioBroker-Systemkonfiguration.' },
        locationName: { description: 'Angezeigter Ortsname.' },
        localTempDatapoint: { description: 'Datenpunkt eines eigenen Thermometers statt der Online-Temperatur.' },
        forecastDays: { description: 'Anzahl Vorhersagetage.' },
        forecastTempThresholds: { description: 'Schwellenwerte, die die Vorhersagebalken einfärben.' },
        feelsLikeStyle: { description: 'Gefühlte Temperatur als "text", als "icon" oder "hidden".' },
        showPressure: {
            description:
                'Luftdruck (auf Meereshöhe reduziert, hPa) hinter Luftfeuchte/Bewölkung in der Zeile des aktuellen Wetters. Im Custom-Layout als Feld "pressure" / "pressureValue".',
        },
        refreshMinutes: { description: 'Abstand der Aktualisierung in Minuten.' },
        showEffects: {
            description:
                'Nur im Custom-Layout: animierter Himmel hinter dem Raster (Regen, Schnee, Sonne, Wolken, Nebel, Gewitter, nachts Mond und Sterne), passend zum aktuellen Wetter. Das Layout "effects" hat ihn immer.',
        },
        skyStyle: {
            description:
                'Layout "effects" bzw. showEffects: "auto" (Standard) richtet sich nach dem Theme: im hellen Theme helle Pastellfarben mit dunkler Schrift, im dunklen Theme dunkler Himmel mit weißer Schrift, jeweils tags und nachts. "natural" färbt den Himmel wie draußen (tags blau, Regen und Gewitter dunkel, nachts dunkel; weiße Schrift), "bright" ist unabhängig vom Theme tagsüber hell und nachts dunkel.',
        },
        effectAnimation: {
            description:
                'Layout "effects" bzw. showEffects: false zeichnet den Himmel als stehendes Bild, z. B. für schwache Wandtablets.',
        },
    },
    aircontrol: {
        deviceType: {
            description:
                'Herstellerprofil: "mitsubishi-local-control", "daikin-cloud" oder "custom" für frei gewaehlte Datenpunkte.',
        },
        deviceName: { description: 'Name des erkannten Geraets, dient als Titel solange kein eigener gesetzt ist.' },
        powerDp: { description: 'Datenpunkt für Ein/Aus.' },
        currentTempDp: { description: 'Datenpunkt der Ist-Temperatur.' },
        targetTempDp: {
            description:
                'Datenpunkt der Soll-Temperatur. Enthält der Pfad "{mode}", wird der Platzhalter durch den Namen der laufenden Betriebsart ersetzt (Daikin hat je Betriebsart einen eigenen Sollwert); Betriebsarten ohne diesen Datenpunkt zeigen keine Soll-Temperatur.',
        },
        tempMin: { description: 'Untere Grenze der Soll-Temperatur. Leer = Grenze aus dem Datenpunkt.' },
        tempMax: { description: 'Obere Grenze der Soll-Temperatur. Leer = Grenze aus dem Datenpunkt.' },
        tempStep: { description: 'Schrittweite der Soll-Temperatur. Leer = Schrittweite aus dem Datenpunkt.' },
        modeDp: { description: 'Datenpunkt der Betriebsart. Seine common.states liefern die Auswahlknöpfe.' },
        fanSpeedDp: { description: 'Datenpunkt der Lüfterstufe. Darf wie targetTempDp "{mode}" enthalten.' },
        fanSpeedFixedDp: {
            description:
                'Datenpunkt der festen Lüfterstufe (z. B. 1..5). Wird nur angeboten, solange die Lüfterstufe auf "fixed" steht. Darf "{mode}" enthalten.',
        },
        vaneVDp: { description: 'Datenpunkt der senkrechten Luftklappe. Darf "{mode}" enthalten.' },
        vaneHDp: { description: 'Datenpunkt der waagerechten Luftklappe. Darf "{mode}" enthalten.' },
        ecoDp: { description: 'Datenpunkt des Sparbetriebs.' },
        boostDp: { description: 'Datenpunkt der Schnellstufe (Daikin: powerfulMode).' },
        onlineDp: { description: 'Datenpunkt der Erreichbarkeit.' },
        errorDp: { description: 'Datenpunkt der Störungsmeldung.' },
        consumptionDp: { description: 'Datenpunkt des Verbrauchs.' },
        humidityDp: { description: 'Datenpunkt der Raumluftfeuchte.' },
        outsideTempDp: { description: 'Datenpunkt der Außentemperatur.' },
        showBoost: { description: 'Taste für die Schnellstufe anzeigen.' },
        showHumidity: { description: 'Raumluftfeuchte in der Fußzeile anzeigen.' },
    },
    energiebilanz: {
        bars: {
            description:
                'Gruppen (je ein Balken bzw. eine Torte). Jeder Eintrag rechnet über den gewählten Zeitraum EINE Zahl aus ' +
                '(aggregate) — z. B. "consumption" = Verbrauch/Ertrag eines Zählers im Zeitraum, also die Differenz ' +
                'zwischen Anfang und Ende. Eine Gruppe mit nur einem Eintrag zeigt diese Zahl als Summe über dem Balken. ' +
                'Zähler in Wh, Anzeige in kWh: am Eintrag valueFactor 0.001 + valueTransform "wh-kwh" + unit "kWh" ' +
                '(bei delta/consumption wird vor der Differenz umgerechnet). Ein totalDatapoint in anderer Einheit ' +
                'bekommt totalValueFactor; totalValue steht schon in der Anzeige-Einheit.',
        },
        valueAutoUnit: {
            description:
                'Werte, Gruppensummen und Donut-Mitte wandern auf der Vorsilben-Leiter (850 Wh, 1,25 kWh, 3,4 MWh); ' +
                'Ausgangspunkt ist die Einheit des Eintrags bzw. unit. Prozente bleiben unberührt.',
        },
        range: {
            description:
                'Zeitraum, über den die Einträge aggregiert werden. Im Frontend umschaltbar (visibleRanges), solange lockRange aus ist.',
        },
        rangeCustomValue: { description: 'Länge des Zeitraums bei range "custom".' },
        rangeCustomUnit: {
            description:
                'Einheit von rangeCustomValue: m (Minuten), h (Stunden), d (Tage), w (Wochen), M (Kalendermonate), y (Kalenderjahre).',
        },
        rangeChips: {
            description:
                'Eigene Zeitraum-Chips wie im erweiterten Diagramm, z. B. ["1M", "3M=Quartal", "12M"]; ersetzt visibleRanges. ' +
                '"total" wird hier nicht angeboten.',
        },
        visibleRanges: {
            description:
                'Welche eingebauten Zeiträume der Umschalter anbietet ("1y" nur, wenn hier gesetzt). Wirkungslos, sobald rangeChips gesetzt ist.',
        },
        ...navNotes(PLAIN_NAV),
        showTotals: { description: 'Summe der Gruppe neben ihrem Titel anzeigen.' },
        showPercent: { description: 'Anteil in Prozent in den Segmenten anzeigen.' },
        legendFormat: { description: 'Inhalt jeder Legendenzeile: Symbol, Name und/oder Wert.' },
        barTitleFontSize: { description: 'Schriftgröße des Gruppentitels in px. Leer = 12.' },
        totalFontSize: { description: 'Schriftgröße der Gruppensumme in px. Leer = 14.' },
        legendFontSize: { description: 'Schriftgröße der Legende in px; die Symbole wachsen mit. Leer = 12.' },
        percentFontSize: {
            description:
                'Schriftgröße der Prozentwerte in Segmenten und Tortenstücken in px. Leer = 11 (bei Torte/Donut relativ zur Diagrammgröße).',
        },
        unit: {
            description:
                'Einheit hinter jedem Wert und der Summe; ein Eintrag kann sie mit eigener unit überschreiben.',
        },
    },
    echartsPreset: {
        keepAlive: {
            description:
                'Diagramm beim Tab- und Bereichswechsel geladen lassen. Aus: verborgen wird der Rahmen verworfen und beim Zurückkehren frisch geladen - sonst läuft das Diagramm auf jedem besuchten Tab weiter.',
        },
    },
    echart: {
        echartMode: {
            description:
                '"timeseries" = Verlauf über die Zeit, "comparison" = Balkenvergleich, "json" = fertige ECharts-Option aus einem Datenpunkt.',
        },
        echartSeries: { description: 'Die Datenreihen des Diagramms.' },
        echartRange: { description: 'Angezeigter Zeitraum.' },
        echartRangeCustomValue: { description: 'Länge des eigenen Zeitraums.' },
        echartRangeCustomUnit: {
            description:
                'Einheit des eigenen Zeitraums: m (Minuten), h (Stunden), d (Tage), w (Wochen), M (Kalendermonate), y (Kalenderjahre).',
        },
        echartVisibleRanges: {
            description:
                'Welche eingebauten Zeiträume der Umschalter anbietet. Wirkungslos, sobald rangeChips gesetzt ist.',
        },
        ...navNotes({
            paging: 'echartDayNav',
            startOnCurrent: 'echartDayNavDefault',
            anchor: 'echartNavAnchor',
            group: 'echartNavGroup',
            groupMode: 'echartNavGroupMode',
            dateDp: 'echartNavDateDp',
            endDp: 'echartNavEndDp',
            freeRange: 'echartNavFreeRange',
            idleReset: 'echartNavIdleReset',
            rangeDp: 'echartNavRangeDp',
            commandDp: 'echartNavCommandDp',
        }),
        rangeChips: {
            description:
                'Eigene Zeitraum-Chips im Frontend, ersetzen die eingebauten samt eigenem Zeitraum. Kürzel aus Zahl + ' +
                'Einheit (m = Minute, h, d, w, M = Monat, y = Jahr; Groß-/Kleinschreibung zählt) oder "total", optional ' +
                'mit eigener Beschriftung nach "=": ["1M", "3M=Quartal", "12M", "total"]. Ein "+" hängt einen Vorlauf in ' +
                'die Zukunft an (nur Zeitreihe, Prognosen): "2d+36h=Prognose" = rollend jetzt − 12 h bis jetzt + 36 h; ' +
                'überschreibt echartRangeLead für diesen Chip ("+0h" = ohne). Ein "/" am Ende legt die Balkenbreite der ' +
                'Zähler-Reihen (aggregate "delta") fest, solange der Chip aktiv ist: "2y/M=2 Jahre" = zwei Jahre in ' +
                'Monatsbalken; Codes h, d, w, M, q (Quartal), y, auto; überschreibt deltaBucket der Reihen. Steht der ' +
                'Standard-Zeitraum nicht in der Liste, startet das Diagramm mit dem ersten Eintrag. Leer = eingebaute Chips.',
        },
        intervalChips: {
            description:
                'Eigene Chip-Leiste im Frontend, mit der man die Balkenbreite der Zähler-Reihen (aggregate "delta") ' +
                'umschaltet, z. B. ["d", "w", "M", "q", "y"] (Tag, Woche, Monat, Quartal, Jahr; "auto" = nach Zeitraum, ' +
                '"h" = Stunde). Die Wahl gilt für alle delta-Reihen und schlägt deltaBucket und das "/…" eines Zeitraum-Chips, ' +
                'bis ein Chip mit eigenem "/…" gewählt wird. Chips, die zum aktiven Zeitraum über 1500 oder keinen ganzen ' +
                'Balken ergäben, sind ausgegraut. Ohne delta-Reihe keine Leiste. Leer = keine Leiste.',
        },
        echartRangeLead: {
            type: 'string',
            default: '',
            description:
                'Prognosen (nur echartMode "timeseries"): Vorlauf des rollenden Zeitraums in die Zukunft, Kürzel wie ' +
                'rangeChips ("36h", "1d"). Die Länge bleibt, das Fenster endet so weit nach jetzt: Chip "2d" + "36h" = ' +
                'jetzt − 12 h bis jetzt + 36 h; die Abfrage liest bis dorthin, die Achse endet dort (Jetzt-Linie mittendrin, ' +
                'echartNowLine). Gilt für Chips ohne eigenes "+…". Leer = endet bei jetzt. Die Prognosewerte müssen mit ' +
                'eigenem Zeitstempel im History-Adapter liegen (storeState).',
        },
        echartNavFuture: {
            type: 'string',
            default: 'none',
            description:
                'Prognosen (nur echartMode "timeseries", setzt echartDayNav voraus): wie weit ‹ › und Datum in die ' +
                'Zukunft dürfen. "none" (Standard) = nie über jetzt hinaus; "data" = › bleibt aktiv, solange eine Reihe ' +
                'einen Punkt hinter dem Fensterende hat (eigene Abfrage des neuesten Zeitstempels, alle 15 min); ' +
                'Zahl + Einheit wie "16d" = feste Grenze ab jetzt. Kalender und echartNavDateDp nehmen dann ebenfalls ' +
                'Fenster in der Zukunft an. Abfrage und Achse enden nicht mehr bei jetzt.',
        },
        echartNavCurrent: {
            type: 'string',
            enum: ['contains-now', 'starts-today'],
            default: 'contains-now',
            description:
                'Was ⇥ (aktueller Zeitraum) zeigt (nur echartMode "timeseries", setzt echartDayNav voraus): ' +
                '"contains-now" (Standard, für Verbrauch) = das Fenster, das mit heute endet (2d = gestern + heute); ' +
                '"starts-today" (für Prognosen) = das Fenster, das heute beginnt (2d = heute + morgen, 7d = heute + 6 ' +
                'Tage; Stunden-Chips ab der laufenden Stunde). Gilt auch für echartDayNavDefault und den Befehl "today".',
        },
        echartShowCurrent: { description: 'Aktuellen Wert je Reihe über dem Diagramm anzeigen.' },
        echartCurrentFrom: {
            description:
                '"last" nimmt den letzten Punkt der Reihe, "first" den ersten. Verbrauch/Ertrag, Differenz, ' +
                'Min/Max/Mittel über den gewählten Zeitraum: periodValue an der Serie (Rezept "kurve-zeitraumwert").',
        },
        echartPeriodPlacement: {
            description:
                'Wo die Zeitraum-Kennzahlen (periodValue der Serien) stehen: "legend" hängt sie an den Legendeneintrag ' +
                '("Einspeisung: 6,59 kWh"), "row" = eigene Zeile über dem Diagramm (eine Zeile höher). Bei ' +
                'ausgeblendeter Legende immer "row".',
        },
        echartCurrentAlign: { description: 'Ausrichtung des Aktuell-Blocks.' },
        echartShowValues: { description: 'Werte an den Datenpunkten beschriften.' },
        echartShowStackPercent: { description: 'Bei gestapelten Reihen zusätzlich den Prozentanteil beschriften.' },
        echartShowLegend: {
            description:
                'Legende anzeigen; ein Klick auf einen Eintrag blendet die Reihe aus. Im Modus comparison ' +
                'standardmäßig aus (die Balken stehen dort schon an der x-Achse).',
        },
        echartShowGridLines: { description: 'Gitternetz einzeichnen.' },
        echartNowLine: {
            description:
                'Senkrechte Linie bei der aktuellen Uhrzeit (wandert alle 30 s mit). Mit Zeitachse ' +
                '(Zeitreihe, JSON mit Zeitachse) nur, wenn „jetzt“ im gezeigten Zeitraum liegt — ' +
                'also in der Tagesansicht von heute, bei Prognosen/Preiskurven mit Zukunftswerten; ' +
                'bei rollenden Zeiträumen endet die Achse am letzten Messwert. Im JSON-Modus mit ' +
                'Kategorie-Achse steht sie bei der Beschriftung aus echartNowLineMatch. Nicht im Vergleichs-Modus.',
        },
        echartNowLineMatch: {
            description:
                'Nur JSON-Modus ohne Zeitachse: Text, den die Beschriftung der „aktuellen“ Kategorie enthält ' +
                '(Groß/klein egal, erste Fundstelle) — z. B. "jetzt" bei Labels wie "heute 19:00", "▶ jetzt". ' +
                'Leer = keine Linie auf der Kategorie-Achse.',
        },
        echartNowLineColor: { description: 'Farbe der Jetzt-Linie (Hex oder CSS-Variable), Standard #ef4444.' },
        echartNowLineLabel: {
            description:
                'Beschriftung an der Jetzt-Linie, z. B. "jetzt" oder "jetzt {HH:mm}" — {…} ist ein Datumsmuster ' +
                '(HH, mm, dd, MM, yyyy) und wird durch die aktuelle Zeit ersetzt. In der Linienfarbe, 11 px, auf der ' +
                'Kartenfarbe, innerhalb der Zeichenfläche. Leer (Standard) = keine Beschriftung. Gilt auch für die ' +
                'Kategorie-Achse (echartNowLineMatch).',
        },
        echartNowLinePosition: {
            description:
                'Wo die Beschriftung der Jetzt-Linie steht: "top" (Standard, oberes Ende) oder "bottom" (unteres Ende).',
        },
        echartAnimation: { description: 'Übergänge animieren.' },
        echartTooltip: {
            description:
                'Tooltip samt Achsen-Zeiger beim Zeigen/Tippen auf das Diagramm anzeigen (Standard true). false = kein Tooltip.',
        },
        echartLiveInterval: {
            description:
                'Live-Werte höchstens alle N Sekunden übernehmen (gesammelt, je Reihe der letzte Wert). Für Datenpunkte, die sehr oft melden; leer/0 = sofort.',
        },
        echartShowXAxis: { description: 'X-Achse anzeigen.' },
        echartXLabelCount: {
            description:
                'Nur mit Zeitachse (Zeitreihe, JSON mit echartJsonTimeAxis): ungefähre Zahl der Beschriftungen auf der Zeitachse (1–24, leer = automatisch, ' +
                'ECharts-Standard 5). Richtwert — die Ticks rasten auf runde Zeiten ein; sich überschneidende ' +
                'Beschriftungen fallen ohnehin weg. Für schmale Diagramme z. B. 3.',
        },
        echartShowYAxis: { description: 'Linke Y-Achse anzeigen.' },
        echartShowYAxisRight: { description: 'Rechte Y-Achse anzeigen.' },
        echartLeftUnit: { description: 'Einheit der linken Y-Achse.' },
        echartRightUnit: { description: 'Einheit der rechten Y-Achse.' },
        echartLeftMin: { description: 'Fester Anfang der linken Y-Achse.' },
        echartLeftMax: { description: 'Festes Ende der linken Y-Achse.' },
        echartRightMin: { description: 'Fester Anfang der rechten Y-Achse.' },
        echartRightMax: { description: 'Festes Ende der rechten Y-Achse.' },
        echartRefLines: {
            description:
                'Waagerechte Referenzlinien (Sollwert, Grenzwert): fester value oder valueDp (gewinnt); mit valueTo/valueToDp ein Band. ' +
                'axis 0/1 = linke/rechte Achse. Linie außerhalb der Daten zieht die Achse mit. Nicht im Vergleichs-Modus.',
        },
        echartLeftMinDp: { description: 'Datenpunkt, der den Anfang der linken Y-Achse liefert.' },
        echartLeftMaxDp: { description: 'Datenpunkt, der das Ende der linken Y-Achse liefert.' },
        echartRightMinDp: { description: 'Datenpunkt, der den Anfang der rechten Y-Achse liefert.' },
        echartRightMaxDp: { description: 'Datenpunkt, der das Ende der rechten Y-Achse liefert.' },
        echartJsonExtra: { description: 'Zusätzliche ECharts-Option, die über die erzeugte gelegt wird.' },
        echartJsonTimeAxis: { description: 'Im JSON-Modus die X-Achse als Zeitachse behandeln.' },
        echartJsonAxisBounds: { description: 'Im JSON-Modus die Achsengrenzen aus dieser Konfiguration übernehmen.' },
    },
    map: {
        center: { description: 'Kartenmittelpunkt als [Breitengrad, Längengrad].' },
        zoom: {
            description:
                'Zoomstufe der Karte, 1–22. Über der letzten Stufe des Kachel-Servers (19, Gelände 17) werden die Kacheln vergrößert. Bei followMarkers die Obergrenze des automatischen Zentrierens.',
        },
        mapStyle: {
            description:
                "Kartenstil. 'custom' = eigener Kachel-Server aus tileUrl (z. B. lokaler Kachel-Cache ohne Internet); ohne tileUrl gilt standard.",
        },
        satelliteLabels: {
            description:
                'Beim Kartentyp Satellit Ortsnamen und Grenzen (Esri) über das Luftbild legen, auch nach Umschalten im Frontend. Standard an.',
        },
        tileUrl: {
            description:
                "Eigener Kachel-Server: URL-Vorlage mit {z}/{x}/{y}, optional {s} für Subdomains. Zusammen mit mapStyle 'custom' setzen. Ist tileUrl gesetzt, gilt sie unabhängig von mapStyle; für einen festen Kartentyp tileUrl entfernen.",
        },
        tileAttribution: { description: 'Quellenangabe unter der Karte für den eigenen Kachel-Server (tileUrl).' },
        tileMinZoom: {
            description:
                'Eigener Kachel-Server: kleinste Zoomstufe mit Kacheln (0–22). Harte Grenze, weiter hinaus lässt sich die Karte nicht zoomen. Leer = 0.',
        },
        tileMaxZoom: {
            description:
                'Eigener Kachel-Server: größte Zoomstufe mit Kacheln (0–22). Harte Grenze, weiter hinein lässt sich die Karte nicht zoomen, auch nicht bei followMarkers oder Schnellzugriff-Zoom. Leer = 22 (ab 19 vergrößert).',
        },
        markers: { description: 'Die Markierungen auf der Karte.' },
        homeMarkerId: { description: 'Id der Markierung, die als Zuhause gilt.' },
        followMarkers: { description: 'Kartenausschnitt automatisch an die Markierungen anpassen.' },
        markerSpread: {
            description:
                'Markierungen auf (fast) derselben Stelle nebeneinander statt übereinander zeichnen, z. B. zwei Personen zu Hause. Wird je Zoomstufe neu berechnet. Standard an; false = übereinander.',
        },
        showDistance: { description: 'Entfernung zur Zuhause-Markierung anzeigen.' },
        quickViews: { description: 'Gespeicherte Kartenausschnitte zum Anspringen.' },
        chipsPosition: { description: 'Wo die Chips über der Karte liegen.' },
        chipsCorner: { description: 'In welcher Ecke die Chips liegen.' },
        styleChipsCorner: { description: 'In welcher Ecke die Stil-Umschalter liegen.' },
        lines: {
            description:
                'Linien auf der Karte: [{id, source, label?, color?, width?, …}]. source "route" = Route entlang der Straßen zwischen zwei Markierungen (fromMarkerId, toMarkerId, profile car|bike|foot; OSRM, Länge + Fahrzeit). source "json" = aufgezeichnete Strecke aus einem DP mit Punkteliste (dp, pointsPath?, latPath?, lonPath?; auch GeoJSON; "name"/"lineColor" im Wert werden übernommen). source "history" = Verlauf eines Positions-DPs (dp, historyInstance?, historyHours? Std. Standard 24 – gilt nur ohne rangeChips/dayNav/navGroup/navRangeDp); statt dp auch latDp + lonDp = zwei getrennte Zahl-DPs für Breite und Länge (places, Life360, Fahrzeug-Adapter), beide mit History-Aufzeichnung – Werte innerhalb von 2 s ergeben einen Punkt, fehlt einer, gilt sein letzter Wert. maxPoints? (json/history, Standard 2000) = höchstens so viele Punkte zeichnen; längere Strecken werden per Douglas-Peucker über den ganzen Zeitraum vereinfacht (Länge und Zeitleiste rechnen mit allen Punkten). Lange Zeiträume liest die Karte tageweise. showPoints zeigt bei json/history einen Punkt je Messung mit Zeit/Tempo/Genauigkeit. markerId (Id aus markers) koppelt eine Markierung an die Linie: mit lineChips blendet der Chip Linie und Markierung gemeinsam aus.',
        },
        lineInfo: {
            description:
                'Ecke des Infokastens mit Name, Länge und Fahrzeit je Linie (top-left|top-right|bottom-left|bottom-right), "off" blendet ihn aus. Standard bottom-left.',
        },
        ...navNotes(PLAIN_NAV),
        rangeChips: {
            description:
                'Zeitraum-Chips über der Karte wie beim Diagramm, z. B. ["6h", "24h", "7d", "1M=Monat"]. Aufgezeichnete Strecken (history/json mit Zeitstempeln) zeigen dann den gewählten Zeitraum statt historyHours. Der erste Chip ist der Start-Zeitraum. "total" wird nicht angeboten. Mit navGroup teilen Karte und Diagramme Chip und Datum (Wohnmobil-Strecke neben Temperatur/Batterie).',
        },
        dayNav: {
            description:
                'Blätter-Leiste (‹ › ⇥ + Datum) über der Karte, Schritt = aktiver Zeitraum-Chip; ohne rangeChips ein Kalendertag (früher: Tagesleiste). Strecken zeigen das gewählte Fenster; nur ein Fenster bis jetzt bekommt den Live-Wert.',
        },
        dayNavDefault: {
            description:
                'Mit dayNav: startet auf dem aktuellen Zeitraum (bei 24 Std: heute 00:00–24:00). Bei der Karte Standard an; false = rollend bis jetzt.',
        },
        lineChips: {
            description:
                'Ein Chip je Linie über der Karte (Name aus label oder den Daten). Standard: immer nur eine Linie sichtbar, Tippen wechselt – z. B. eine Strecke je Person. Mit lines[].markerId schaltet der Chip auch die Markierung der Person.',
        },
        lineChipsMulti: {
            description: 'Mit lineChips: Chips schalten jede Linie einzeln ein/aus statt nur eine zu zeigen.',
        },
        timeline: {
            description:
                'Zeitleiste unter der Karte für die erste sichtbare Strecke (history/json mit Zeitstempeln): Aufenthalte mit Adresse (OpenStreetMap/Photon) und Fahrten mit Dauer und km. Liegt ein Aufenthalt an einem Marker mit festen Koordinaten oder Adresse, erscheint dessen Name mit ★. Gut zusammen mit dayNav bzw. rangeChips.',
        },
        stayRadius: {
            description: 'Zeitleiste: Radius in Metern, in dem man als „am selben Ort“ gilt (Standard 100).',
        },
        stayMinutes: { description: 'Zeitleiste: Mindestdauer in Minuten für einen Aufenthalt (Standard 10).' },
    },
    // Door lock (#1092). datapoint = state of the lock; writes go to the action datapoints.
    lock: {
        lockPreset: {
            description:
                'Wertzuordnung: "typedetector" (Standard; ioBroker-type-detector-Schloss wie Matter, Aliase, HM Keymatic: ' +
                'SET/STATE boolean, true = entriegelt, OPEN-Taster), "hmip_dld" (LOCK_STATE 1/2 lesen, LOCK_TARGET_LEVEL ' +
                '0/1/2 schreiben), "nuki_local" (status.lockState 0…255, je Aktion ein Taster commands.*), "nuki_extended" ' +
                '(state.lockState 0…255, lockCommandDp _ACTION 1 = entriegeln, 2 = verriegeln, 3 = öffnen), "nukihub" ' +
                '(MQTT lock/state und lock/action als Text), "boolean" (true = verriegelt) oder "custom" (state*/cmd*Value).',
        },
        lockCommandDp: {
            description:
                'Datenpunkt, in den alle Befehle geschrieben werden (HmIP LOCK_TARGET_LEVEL, Matter SET, NukiHub ' +
                'lock/action). Leer = in datapoint schreiben (Keymatic STATE).',
        },
        cmdLockDp: {
            description: 'Eigener Datenpunkt für „Verriegeln“ (z. B. nuki-local commands.lock). Leer = lockCommandDp.',
        },
        cmdUnlockDp: {
            description: 'Eigener Datenpunkt für „Entriegeln“ (z. B. commands.unlock). Leer = lockCommandDp.',
        },
        cmdOpenDp: {
            description:
                'Eigener Datenpunkt für „Öffnen“ (Falle ziehen: Matter/Keymatic OPEN, nuki-local commands.unlatch). Leer = lockCommandDp.',
        },
        cmdLockValue: { description: 'Nur lockPreset "custom": Wert für „Verriegeln“ (true/false, Zahl oder Text).' },
        cmdUnlockValue: { description: 'Nur lockPreset "custom": Wert für „Entriegeln“.' },
        cmdOpenValue: { description: 'Nur lockPreset "custom": Wert für „Öffnen“. Leer = kein Öffnen.' },
        stateLocked: { description: 'Nur lockPreset "custom": Werte von datapoint für „verriegelt“, kommagetrennt.' },
        stateUnlocked: { description: 'Nur lockPreset "custom": Werte für „entriegelt“, kommagetrennt.' },
        stateOpen: { description: 'Nur lockPreset "custom": Werte für „geöffnet“ (Falle gezogen), kommagetrennt.' },
        stateMoving: { description: 'Nur lockPreset "custom": Werte für „fährt“, kommagetrennt.' },
        stateJammed: { description: 'Nur lockPreset "custom": Werte für „blockiert“, kommagetrennt.' },
        movingDp: {
            description:
                'Optionaler Datenpunkt „Motor läuft“ (HmIP ACTIVITY_STATE, Keymatic DIRECTION); Werte in movingValues.',
        },
        movingValues: { description: 'Werte von movingDp, die „fährt“ bedeuten, kommagetrennt (Standard "true,1").' },
        errorDp: {
            description: 'Optionaler Fehler-Datenpunkt (HmIP ERROR_JAMMED, Keymatic ERROR) → Zustand „blockiert“.',
        },
        errorValues: {
            description: 'Werte von errorDp, die einen Fehler bedeuten, kommagetrennt (Standard "true,1").',
        },
        lastActionDp: {
            description: 'Text der letzten Aktion (nuki-local activity.lastActionText) für die Zeile „Letzte Aktion“.',
        },
        lastUserDp: { description: 'Wer zuletzt bedient hat (nuki-local activity.lastUser).' },
        lastTimeDp: {
            description: 'Zeitpunkt der letzten Aktion (ISO-Text oder Zeitstempel), angezeigt als „vor … Minuten“.',
        },
        logDp: {
            description:
                'Protokoll-Datenpunkt (nuki-extended smartlocks.<schloss>.logs, JSON-Liste der Nuki-Web-Ereignisse): ' +
                'die Zeile „Letzte Aktion“ zeigt dann den neuesten Eintrag mit Wer und Wie (App, Keypad-Code, ' +
                'Fingerabdruck, Knopf, Automatik …) und öffnet per Klick das Protokoll als Popup. Gerät erkennen setzt ihn.',
        },
        showLog: { description: 'Protokoll-Zugang anzeigen (Standard true; nur mit logDp).' },
        allowLock: { description: 'Knopf „Verriegeln“ anbieten (Standard true).' },
        allowUnlock: { description: 'Knopf „Entriegeln“ anbieten (Standard true).' },
        allowOpen: { description: 'Knopf „Öffnen“ anbieten (Standard true, wenn ein Öffnen-Wert existiert).' },
        confirmOpen: { description: 'Rückfrage vor „Öffnen“ (Standard true — die Tür springt auf).' },
        confirmUnlock: { description: 'Rückfrage vor „Entriegeln“ (Standard false).' },
        confirmLock: { description: 'Rückfrage vor „Verriegeln“ (Standard false).' },
        lockBlockDp: {
            description:
                'Sperre fürs Verriegeln (#1092): meist der Türkontakt. Solange er „offen“ meldet (lockBlockValues), ' +
                'ist „Verriegeln“ gesperrt bzw. fragt nach (lockBlockMode), und die zweite Zeile (compact: die Zustandszeile) zeigt „Tür offen“. ' +
                'Unabhängig von windowDp, das nur das Status-Symbol zeigt.',
        },
        lockBlockValues: {
            description: 'Kommagetrennte Werte von lockBlockDp, die „offen“ bedeuten. Leer = true,1,2,open,tilted.',
        },
        lockBlockMode: {
            description:
                'block (Standard) = Verriegeln-Knopf ausgegraut, ein Druck zeigt nur den Hinweis; ' +
                'warn = Rückfrage „Tür ist offen – trotzdem verriegeln?“.',
        },
        showLabel: { description: 'Zustandstext (Verriegelt / Entriegelt / Geöffnet / Fährt / Blockiert) anzeigen.' },
        showIcon: { description: 'Großes Zustandssymbol anzeigen (folgt dem Zustand, nicht wählbar).' },
        showActions: { description: 'Aktions-Knöpfe anzeigen (compact: Umschalten + Öffnen als Symbol-Knöpfe).' },
        lockedIcon: {
            description:
                'Symbol im Zustand „verriegelt“ (Lucide-Name, Iconify-ID oder iob:<adapter>/<pfad>). Leer = Lock.',
        },
        lockedColor: {
            description:
                'Farbe im Zustand „verriegelt“ für Symbol, Zustandstext und hervorgehobenen Knopf; am besten var(--accent-…). Leer = grün.',
        },
        unlockedIcon: {
            description:
                'Symbol im Zustand „entriegelt“ (Lucide-Name, Iconify-ID oder iob:<adapter>/<pfad>). Leer = LockOpen.',
        },
        unlockedColor: {
            description:
                'Farbe im Zustand „entriegelt“ für Symbol, Zustandstext und hervorgehobenen Knopf; am besten var(--accent-…). Leer = gelb.',
        },
        openIcon: {
            description:
                'Symbol im Zustand „geöffnet“ (Lucide-Name, Iconify-ID oder iob:<adapter>/<pfad>). Leer = DoorOpen.',
        },
        openColor: {
            description:
                'Farbe im Zustand „geöffnet“ für Symbol, Zustandstext und hervorgehobenen Knopf; am besten var(--accent-…). Leer = Akzent.',
        },
        movingIcon: {
            description:
                'Symbol im Zustand „fährt“ (Lucide-Name, Iconify-ID oder iob:<adapter>/<pfad>). Leer = Loader2 drehend.',
        },
        movingColor: {
            description:
                'Farbe im Zustand „fährt“ für Symbol, Zustandstext und hervorgehobenen Knopf; am besten var(--accent-…). Leer = Akzent.',
        },
        jammedIcon: {
            description:
                'Symbol im Zustand „blockiert“ (Lucide-Name, Iconify-ID oder iob:<adapter>/<pfad>). Leer = TriangleAlert.',
        },
        jammedColor: {
            description:
                'Farbe im Zustand „blockiert“ für Symbol, Zustandstext und hervorgehobenen Knopf; am besten var(--accent-…). Leer = rot.',
        },
        unknownIcon: {
            description:
                'Symbol im Zustand „unbekannt“ (Lucide-Name, Iconify-ID oder iob:<adapter>/<pfad>). Leer = HelpCircle.',
        },
        unknownColor: {
            description:
                'Farbe im Zustand „unbekannt“ für Symbol, Zustandstext und hervorgehobenen Knopf; am besten var(--accent-…). Leer = grau.',
        },
        showLastAction: {
            description: 'Zeile „Letzte Aktion“ anzeigen, sofern lastActionDp/lastUserDp/lastTimeDp gesetzt sind.',
        },
        actionHighlight: {
            description:
                'Welche Aktions-Knöpfe farbig hervorgehoben werden: "current" (Standard) = der Knopf des aktuellen ' +
                'Zustands (verriegelt → Verriegeln), "available" = die Knöpfe, die den Zustand ändern würden ' +
                '(verriegelt → Entriegeln + Öffnen, entriegelt → Verriegeln + Öffnen), jeweils in der Farbe des ' +
                'Zielzustands; "none" = keiner. Nicht im Layout "compact".',
            enum: ['current', 'available', 'none'],
        },
        openButtonColor: {
            description:
                'Feste Farbe für den Knopf „Öffnen“, unabhängig von actionHighlight immer hervorgehoben ' +
                '(z. B. var(--accent-red) als Warnfarbe). Leer = wie die anderen Knöpfe.',
        },
        iconSize: {
            description:
                'Größe des Zustandssymbols in px (Standard 28). Im Layout "card" („Groß“) füllt das Symbol den ' +
                'freien Platz in der Mitte; iconSize ist dann nur die Untergrenze.',
        },
    },
    alarm: {
        sourceMode: {
            description:
                'Datenquelle: "adapter" (Standard) = ioBroker.alarm-Adapter unter alarmPrefix, alle Pfade fest; ' +
                '"manual" = eigene Datenpunkte (stateDp + optionale *Dp-Felder), für Alarmlösungen ohne den Adapter (#1037).',
        },
        alarmPrefix: { description: 'Nur sourceMode "adapter": Objektpfad der Alarmanlage, z. B. "alarm.0".' },
        showModes: { description: 'Zeile mit den Modus-Buttons anzeigen.' },
        modesSource: {
            description:
                'Woher die Modus-Buttons kommen: "list" (Standard) = Option modes, "json" = JSON aus modesDp. ' +
                'Die JSON-Liste ersetzt die eigene Liste vollständig.',
        },
        modes: {
            description:
                'Modus-Buttons (AlarmModeDef[]). Adapter-Modus: nur die keys off|sharp|inside|night, davon wirken ' +
                'label/icon/color/hidden und die Reihenfolge; fehlende keys werden angehängt. Manueller Modus: beliebig viele, ' +
                'jeder schreibt writeValue (leer = key) in writeDp (leer = stateDp) und leuchtet, wenn stateDp activeWhen ' +
                '(leer = writeValue) enthält; disarm: true markiert den Aus-Button. Anlagen mit einem Bool je Modus: ' +
                'activeDp je Button (leuchtet bei true bzw. activeWhen), stateDp leer lassen — dann zeigt die Statuszeile ' +
                'phase des aktiven Buttons.',
        },
        modesDp: {
            description:
                'Bei modesSource "json": Datenpunkt mit JSON (optional mit ?pfad). Formen: Liste von AlarmModeDef, ' +
                'Map {"0":"Aus","1":"Scharf"} (key = geschriebener Wert), ["Aus","Scharf"] oder {"modes":[…],"zones":[…]}.',
        },
        showModeOff: { description: 'Veraltet — stattdessen modes[{key:"off",hidden:true}]. false blendet "Aus" aus.' },
        showModeSharp: { description: 'Veraltet — stattdessen modes[{key:"sharp",hidden:true}].' },
        showModeInside: { description: 'Veraltet — stattdessen modes[{key:"inside",hidden:true}].' },
        showModeNight: { description: 'Veraltet — stattdessen modes[{key:"night",hidden:true}].' },
        showCountdown: { description: 'Countdown bis zum Scharfschalten anzeigen (manuell: countdownDp).' },
        showDelay: { description: 'Button "Mit Verzögerung" anzeigen (manuell: delayDp).' },
        showCircuits: {
            description: 'Offene Kreise / Kontakte und Meldungen anzeigen (manuell: circuitsDp, contacts, noticeDp).',
        },
        showZones: { description: 'Zonen-Kacheln anzeigen.' },
        zonesSource: {
            description: 'Woher die Zonen kommen: "list" (Standard) = Option zones, "json" = JSON aus zonesDp.',
        },
        zones: {
            description:
                'Zonen (AlarmZoneDef[]). Adapter-Modus: keys one|two|three, nur label/hidden/Reihenfolge wirken. ' +
                'Manuell: 0…n Kacheln, onOffDp wird per Klick umgeschaltet, triggeredDp zeigt ⚠.',
        },
        zonesDp: {
            description:
                'Bei zonesSource "json": Datenpunkt mit JSON-Liste von AlarmZoneDef, ["EG","OG"] oder {"zones":[…]} ' +
                '(darf derselbe DP wie modesDp sein).',
        },
        showPresence: { description: 'Anwesenheits-Schalter anzeigen (manuell: presenceDp).' },
        showLog: { description: 'Ereignisliste anzeigen (manuell: logDp).' },
        logLines: { description: 'Anzahl Zeilen der Ereignisliste.' },
        showPanic: { description: 'Panik-Taste anzeigen (manuell: panicDp).' },
        panicConfirm: { description: 'Vor dem Panikalarm eine Rückfrage anzeigen.' },
        requirePinForDisarm: {
            description:
                'Zum Unscharfschalten die PIN abfragen. Adapter: use.disable_password. Manuell nur mit pinCheck "dp", ' +
                'gilt für Buttons mit disarm: true.',
        },
        requirePinForArm: {
            description:
                'Zum Scharfschalten die PIN abfragen. Adapter: Scharf/Verzögert über use.toggle_password, Innen und Nachtruhe ' +
                'ohne PIN. Manuell (pinCheck "dp"): alle übrigen Buttons und "Verzögert"; je Button über modes[].requirePin übersteuerbar.',
        },
        pinInput: {
            description:
                'Art der PIN-Eingabe (mit requirePinForDisarm/requirePinForArm): "field" = Eingabefeld mit Gerätetastatur, ' +
                '"keypad" = Ziffernblock im Popup (für Wandtablets).',
        },
        compactMode: { description: 'Modus-Buttons in 2 Spalten statt in einer Reihe.' },
        stateDp: {
            description:
                'Manuell, Pflicht: Datenpunkt mit dem Zustand der Anlage (Bool, Zahl oder Text). Modus-Buttons schreiben standardmäßig hierhin.',
        },
        stateMap: {
            description:
                'Manuell: Zuordnung Rohwert → Phase (AlarmStateMapEntry[]: value, phase, label). Leer = true/false heißt ' +
                'armed/off, 0–8 wie der Alarm-Adapter; unbekannte Werte zeigen "off" mit dem Rohwert.',
        },
        triggeredDp: {
            description: 'Manuell: Datenpunkt "Alarm ausgelöst" (zusätzlich zur Phase triggered aus stateMap).',
        },
        sirenDp: { description: 'Manuell: Datenpunkt der Sirene, nur Anzeige (zählt als ausgelöst).' },
        enableableDp: {
            description: 'Manuell: false = Scharfschalten gesperrt; die Scharf-Buttons werden ausgegraut.',
        },
        countdownDp: { description: 'Manuell: Countdown-Datenpunkt, Einheit siehe countdownUnit.' },
        silentCountdownDp: { description: 'Manuell: Countdown bis zum stillen Alarm, Einheit wie countdownUnit.' },
        countdownUnit: {
            description:
                'Manuell: "s" = Restsekunden (Standard), "endTs" = Endzeitpunkt als Zeitstempel (ms oder s), das Widget zählt selbst.',
        },
        circuitsDp: {
            description: 'Manuell: Text-Datenpunkt mit offenen Kreisen, wird mit offenen contacts zusammen angezeigt.',
        },
        contacts: {
            description:
                'Manuell: Fenster/Tür-Kontakte (AlarmContactDef[]: dp, name). Offene (true/1/"open") werden mit Namen gelistet.',
        },
        contactsBlockArm: {
            description: 'Manuell: Scharfschalten sperren, solange ein Kontakt aus contacts offen ist.',
        },
        noticeDp: {
            description:
                'Manuell: Meldung (Text oder Bool). Mit quitDp erscheint sie mit Quittieren-Button, sonst als stiller Hinweis.',
        },
        quitDp: { description: 'Manuell: Datenpunkt, in den "Quittieren" quitValue schreibt.' },
        quitValue: {
            description: 'Manuell: Wert für quitDp (Standard "true"; Zahlen und true/false werden typisiert).',
        },
        delayDp: { description: 'Manuell: Datenpunkt für "Mit Verzögerung" scharf.' },
        delayValue: { description: 'Manuell: Wert für delayDp (Standard "true").' },
        panicDp: { description: 'Manuell: Datenpunkt für den Panikalarm.' },
        panicValue: { description: 'Manuell: Wert für panicDp (Standard "true").' },
        presenceDp: { description: 'Manuell: Bool-Datenpunkt Anwesenheit/Anwesenheitssimulation, Klick schaltet um.' },
        logDp: { description: 'Manuell: Datenpunkt mit dem Ereignis-Log.' },
        logSeparator: {
            description:
                'Manuell: Trenner im Log: "br" (<br>, Standard), "newline" oder "json" (Liste von Texten bzw. {time,text}).',
        },
        pinCheck: {
            description:
                'Manuell: "none" (Standard) = keine PIN; "dp" = PIN-Anfrage in pinDp schreiben, ein Skript prüft und schaltet selbst ' +
                '(das Widget schaltet dann nicht direkt); "aura" = Aura prüft die benannte PIN pinCode auf dem Server ' +
                '(Rate-Limit) und schreibt erst danach selbst. Schutz der Bedienung, kein Zugriffsschutz.',
        },
        pinCode: {
            description:
                'Manuell mit pinCheck "aura": Id einer benannten PIN aus dem Aura-Tresor (Admin › Zugriffsschutz). ' +
                'Eine so benutzte PIN lässt sich nicht löschen.',
        },
        pinDp: { description: 'Manuell mit pinCheck "dp": Datenpunkt für die PIN-Anfrage.' },
        pinPayload: {
            description:
                'Manuell: Inhalt von pinDp — "json" (Standard) = {"pin","mode","dp","value"} mit dem gewünschten Befehl, "pin" = nur die PIN.',
        },
        wrongPinDp: { description: 'Manuell: Rückmeldung "falsche PIN" (Bool), zeigt den Hinweis am PIN-Feld.' },
    },
    calendar: {
        refreshInterval: {
            description:
                'Quellen alle n MINUTEN neu laden. 0 = nie (Adapter-Quellen laden trotzdem bei jeder Änderung ihres Datenpunkts). Beendete Termine verschwinden unabhängig davon innerhalb einer Minute.',
        },
        calendars: { description: 'Die eingebundenen Kalenderquellen.' },
        icalUrl: { description: 'iCal-Adresse einer einzelnen Quelle.' },
        daysAhead: { description: 'Wie viele Tage im Voraus angezeigt werden.' },
        maxEvents: { description: 'Höchstzahl angezeigter Termine.' },
        showCalName: { description: 'Kalendernamen neben dem Termin anzeigen.' },
        showCalIcon: { description: 'Das je Kalender vergebene Icon vor dem Termin anzeigen.' },
        calIconSize: {
            description:
                'Größe des Kalender-Icons in px. 0 = die Größe, die das jeweilige Layout vorgibt (Default 12, Agenda/Card 11, Compact 13, Custom 20).',
        },
        showCalDot: {
            description:
                'Farbige Markierung vor dem Termin anzeigen — im Default-Layout der Punkt, in Agenda der Balken. Card und Compact haben keine.',
        },
        calNameAlign: {
            enum: ['left', 'center', 'right'],
            description:
                'Ausrichtung des Kalendernamens (left/center/right). Wirkt dort, wo der Name eine eigene Zeile oder Spalte hat: Default, Card und Agenda mit fester calNameWidth.',
        },
        showWeek: {
            description:
                'Kalenderwoche anzeigen — in Default und Agenda am ersten Termin jeder Woche, in Card und Compact am angezeigten Termin.',
        },
        calNameWidth: { description: 'Breite der Kalendernamen-Spalte in px.' },
        calFontScale: { description: 'Skaliert die Schrift der Terminliste.' },
        showSummary: { description: 'Terminbezeichnung anzeigen.' },
        showLocation: { description: 'Ort des Termins anzeigen.' },
        showEndTime: {
            description:
                'Endzeit an das Datum anhängen ("Morgen, 09:00 - 10:30"). Nur bei Terminen mit Uhrzeit, die am selben Tag enden; ganztägige und mehrtägige bleiben unverändert.',
        },
        calNameAlways: {
            description:
                'Kalendername im Default-Layout auch dann anzeigen, wenn es nur einen Kalender gibt. Agenda, Card und Compact zeigen ihn immer. showCalName=false schaltet ihn überall aus.',
        },
        showMore: { description: '"Mehr"-Zeile anzeigen, wenn Termine abgeschnitten werden.' },
        highlightEnabled: { description: 'Termine mit Stichwörtern hervorheben.' },
        highlightKeywords: { description: 'Stichwörter für die Hervorhebung, kommagetrennt.' },
        highlightColor: { description: 'Farbe der Hervorhebung.' },
        highlightPriority: { description: 'Hervorgehobene Termine nach oben ziehen.' },
        importantOnly: { description: 'Nur als wichtig markierte Termine zeigen.' },
        importantIcon: { description: 'Icon für wichtige Termine.' },
        hideImportantIcon: { description: 'Icon für wichtige Termine ausblenden.' },
    },
    timer: {
        events: {
            description:
                'Die Schaltzeiten. Mit allowEventConditions kann jedes Ereignis conditions haben (#1107): { clauses: [{ datapoint, operator, value, valueType?, join?, bracket? }], logic? } — dieselben Klauseln wie bei den Widget-Bedingungen, ohne "changed". ' +
                'Nur hier zusätzlich (#1134): operator "unchangedFor" (seit mindestens value Minuten unverändert) und "changedWithin" (in den letzten value Minuten geändert), gemessen an der letzten Wertänderung (lc) — "Licht um 23 Uhr aus, wenn die letzte Bewegung 10 min her ist": [{ datapoint: Melder, operator: "inactive", value: "" }, { datapoint: Melder, operator: "unchangedFor", value: "10" }] und catchUp "until". In Widget-Bedingungen treffen beide nie zu. ' +
                'Der Adapter prüft sie im Moment des Ereignisses; nicht erfüllt (oder Datenpunkt ohne Wert) = das Ereignis entfällt und steht in timers.<id>.lastSkip. Beim Zeitraum gilt die Prüfung am Anfang; entfällt der Anfang, entfällt auch das Ende. ' +
                'Nachholen: conditions.catchUp "minutes" (catchUpMinutes) oder "until" (catchUpUntil "HH:mm") — das Ereignis wartet und schaltet, sobald die Bedingung erfüllt ist, höchstens bis zur nächsten Schaltung der Uhr bzw. zum Ende des Zeitraums ("Sonnenuntergang an, nur wenn jemand da ist — kommt jemand bis 23 Uhr heim, dann an"). ' +
                'conditions.follow (nur Zeitraum): der Zeitraum folgt der Bedingung — fällt sie weg, wird zurückgeschaltet, ist sie wieder erfüllt, wieder ein; das Ende schaltet nur zurück, was noch an ist. ' +
                'conditions.followOffMin (mit follow, #1117): Nachlauf in Minuten — fällt die Bedingung weg, bleibt es so lange an und schaltet nur zurück, wenn sie in der Zeit nicht wieder erfüllt ist ("Licht bei Bewegung, 2 min nach der letzten aus"). ' +
                'conditions.followBack false (mit follow, #1134): nie zurückschalten — das Ereignis schreibt seinen Wert jedes Mal, wenn die Bedingung im Zeitraum erfüllt wird, und nichts bei Wegfall oder am Ende. Für "vergessenes Licht immer nach 2 min ohne Bewegung aus": dailyRange 00:00–00:00 (ganzer Tag), value "false", Klauseln Licht "active" UND Melder "inactive" UND Melder "unchangedFor" "2" UND Licht "unchangedFor" "2", follow true, followBack false. catchUp taugt dafür nicht, das schaltet nur einmal je Ereignis. ' +
                'Täglicher Zeitraum (#1117): trigger { kind: "dailyRange", from, to } — from/to je { kind: "time", hour, minute } oder { kind: "astro", event, offsetMin }; jeden Tag (weekdays zählen für den Anfang) von from bis zum nächsten to, also z. B. Sonnenuntergang bis Sonnenaufgang am nächsten Morgen. Anfang schreibt den Wert, Ende das Gegenteil, wie beim Zeitraum.',
        },
        enabled: { description: 'Ob die Zeitschaltuhr aktiv ist.' },
        targetDp: { description: 'Datenpunkt, den die Schaltzeiten schreiben.' },
        extraTargetDps: {
            description:
                'Weitere Datenpunkte, die bei jeder Schaltzeit (und bei Ausnahme-Werten) denselben Wert wie targetDp bekommen — z. B. mehrere Thermostate mit einem Zeitplan. Brauchen sie andere Werte (Schalter true + Helligkeit 5): extraTargetValues.',
        },
        extraTargetDelays: {
            description:
                'Verzögerung in ms nach dem Auslösen je weiterem Ziel-DP, gleicher Index wie extraTargetDps (#974) — z. B. [0, 3000, 3000] lässt Rollläden gestaffelt anlaufen. targetDp schaltet immer sofort; fehlender Eintrag = 0, max. 600000. ' +
                'Der Adapter führt die Folge aus; ein neues Auslösen, Ausschalten oder Löschen der Uhr verwirft noch offene Schreibvorgänge.',
        },
        extraTargetValues: {
            description:
                'Eigene Werte je weiterem Ziel-DP, gleicher Index wie extraTargetDps (#1135): [{ on: "5", off: "0" }] — off, wenn targetDp offValue, false, 0 oder leer bekommt (auch am Ende eines Zeitraums), on bei jedem anderen Wert. ' +
                'Fehlt on oder off, gilt der Wert von targetDp. Nie mehrere Werte in ein Feld schreiben ("true / 5" geht als Text an alle Ziele).',
        },
        value: { description: 'Wert, den eine Schaltzeit ohne eigenen Wert schreibt (Spalte „Bei Ein“).' },
        offValue: {
            description:
                'Aus-Wert für targetDp (Spalte „Bei Aus“, #1135): wird am Ende eines Zeitraums geschrieben, z. B. Thermostat value "21", offValue "17". Leer = das Gegenteil von value (true → false, 42 → 0, Text → leer).',
        },
        allowEventValue: {
            description:
                'Je Schaltzeit einen eigenen Wert erlauben. Das Ereignis-Popup bietet ohne eventValues Knöpfe passend zum Ziel-DP an: Ein/Aus bei boolean, die Einträge aus common.states, ein Zahlenfeld mit Einheit bei number (#1110).',
        },
        eventValues: {
            description:
                'Werte, die das Ereignis-Popup je Schaltzeit anbietet (#1110), statt der Automatik aus dem Ziel-DP — z. B. beim Thermostat [{value:"21",label:"Komfort"},{value:"17",label:"Eco"}]. ' +
                'value = geschriebener Wert (wie value: true/false, Zahl, Text), label/icon/color = Knopf und Badge in der Ereignisliste. Wirkt nur mit allowEventValue. ' +
                'Mit extraTargetDps (#1135): extraValues = eigener Wert je weiterem Ziel-DP, gleicher Index — z. B. [{id:"dim",value:"true",extraValues:["10"],label:"Gedimmt"},{id:"hell",value:"true",extraValues:["60"],label:"Hell"},{id:"aus",value:"false",label:"Aus"}]. ' +
                'Leerer Eintrag = Ein-/Aus-Wert aus extraTargetValues; das Ende eines Zeitraums schreibt immer die Aus-Werte. Teilen sich Einträge denselben value, braucht jeder eine eigene id, und das Ereignis nennt sie: events[] mit value "true" UND valueId "hell".',
        },
        eventValueFree: {
            description:
                'Mit eventValues zusätzlich freie Eingabe erlauben. Aus (Standard) = nur die gelisteten Werte; der Adapter ignoriert einen anderen events[].value und schreibt value.',
        },
        allowEventConditions: {
            description:
                'Je Schaltzeit Bedingungen erlauben (#1107): Abschnitt „Nur ausführen, wenn …“ im Ereignis-Popup (events[].conditions). Aus = vorhandene Bedingungen gelten nicht. ' +
                'Beim Neuanwenden (reapply, Ende einer Ausnahme) wird die Bedingung der zuletzt fälligen Schaltzeit gegen die aktuellen Werte geprüft; nicht erfüllt = nichts schreiben.',
        },
        allowEventAnnounce: {
            description:
                'Je Schaltzeit eine Sprachansage erlauben (#918): Feld „Ansage“ im Ereignis-Popup (events[].announce, Text oder Sounddatei, [[id]] = Wert), ' +
                'gesprochen über aura.0.speech.say, wenn das Ereignis auslöst (beim Zeitraum nur am Anfang). Damit läuft die Zeitschaltuhr auch ohne targetDp als reiner Ansage-Plan.',
        },
        announceTarget: {
            description:
                'Wo die Ansagen sprechen: "device" (Standard) = auf dem Gerät, auf dem das Ereignis gespeichert wurde (events[].announceClients); "all" = alle Geräte.',
        },
        announceOutputs: {
            description:
                'Nur mit allowEventAnnounce: Ausgabe an Datenpunkte wie in Admin → Ansagen — der fertige Ansagetext wird zusätzlich ohne ack in jeden Datenpunkt geschrieben, ' +
                'z. B. Alexa "alexa2.0.Echo-Devices.<Seriennummer>.Commands.speak", SayIt "sayit.0.tts.text", Sonos "sonos.0.root.<IP>.tts" (bekommt die URL einer MP3 der Online-Stimme). ' +
                'Je Eintrag {dp, volume?}; volume 0–100 steht als "80;Text" davor. Höchstens 20.',
        },
        announceNoDevices: {
            description:
                'Nur mit announceOutputs: die Ansage geht nur an die Datenpunkte, kein Aura-Gerät spricht (announceTarget wirkt dann nicht).',
        },
        reapplyOnStart: {
            description:
                'Beim Adapterstart den Wert schreiben, der laut Plan gerade gilt (aktiver Ausnahme-Wert, sonst die zuletzt fällige Schaltzeit). Unabhängig davon löst der DP timers.<id>.reapply = true (z. B. per Skript) dasselbe jederzeit aus.',
        },
        stateBaseId: { description: 'Objektpfad, unter dem der Adapter die Schaltzeiten ablegt.' },
        timerInstances: {
            description:
                'Nur in Popup-Ansichten und Gerätekarten: Schaltzeiten und Hauptschalter je Gerät, Schlüssel = aufgelöste Ziel-DPs mit "|" verbunden. Jedes Gerät bekommt einen eigenen Plan im Adapter (timers.<Basis>_<Hash>); ohne Eintrag gelten events/enabled der Vorlage. Wird vom Widget gepflegt — nicht selbst setzen.',
        },
        holidaysDp: {
            description:
                'Datenpunkt für Feiertagen. Wert ist entweder ein Boolean (true = heute, false = nicht) oder ein JSON-Array aus "YYYY-MM-DD", Zeiträumen "YYYY-MM-DD/YYYY-MM-DD" und {from,to} (inklusive).',
        },
        vacationDp: {
            description:
                'Datenpunkt für Urlaubstagen. Wert ist entweder ein Boolean (true = heute, false = nicht) oder ein JSON-Array aus "YYYY-MM-DD", Zeiträumen "YYYY-MM-DD/YYYY-MM-DD" und {from,to} (inklusive).',
        },
        holidaysValue: {
            description:
                'Ausnahme-Wert für Feiertage: wird einmal in targetDp geschrieben, sobald holidaysDp den Tag als Feiertag markiert. Solange pausieren alle Schaltzeiten außer denen mit Filter "only-holidays"; endet die Ausnahme, schreibt der Adapter den Wert der zuletzt fälligen regulären Schaltzeit. Leer = aus.',
        },
        vacationValue: {
            description:
                'Ausnahme-Wert für Urlaub (z. B. Absenktemperatur): wird einmal in targetDp geschrieben, sobald vacationDp den Tag als Urlaub markiert. Solange pausieren alle Schaltzeiten außer denen mit Filter "only-vacation"; endet der Urlaub, schreibt der Adapter den Wert der zuletzt fälligen regulären Schaltzeit. Hat Vorrang vor holidaysValue. Leer = aus.',
        },
        showMasterSwitch: { description: 'Hauptschalter der Zeitschaltuhr anzeigen.' },
        showAddButton: {
            description:
                'Taste zum Anlegen einer Schaltzeit anzeigen. Ist die Liste leer, steht die Taste auch bei false da (mit showEvents), sonst ließe sich im Dashboard keine Schaltzeit mehr anlegen.',
        },
        showAstroSymbol: { description: 'Sonnensymbol bei astronomischen Zeiten anzeigen.' },
        showTargetState: {
            description:
                'Aktuellen Wert des Ziel-Datenpunkts im Kopf zeigen (Standard an): Punkt + "Ein"/"Aus", bei Zahlen Wert mit Einheit bzw. Text aus common.states, bei mehreren Zielen "2/3 ein". Eine Hand erscheint, wenn der Wert nach der letzten Schaltung von Hand geändert wurde. Im eigenen Raster: Komponente "target-state", Feld "targetState".',
        },
        showLastRun: {
            description:
                'Letzte Schaltung des Adapters in der Statuszeile ("✓ 07:00 → Ein") und Haken am auslösenden Ereignis (Standard an). Quelle: DP timers.<id>.lastRun, vom Adapter geschrieben. Im eigenen Raster: Komponente "run-line", Feld "lastRun".',
        },
        showNextRun: {
            description:
                'Nächste geplante Schaltung in der Statuszeile ("→ 19:30 → Aus") und Pfeil am Ereignis (Standard an). Berechnet der Adapter mit Wochentagen, Astro-Zeiten, Filtern und Urlaub/Feiertagen (DP timers.<id>.nextRun). Im eigenen Raster: Komponente "run-line", Feld "nextRun".',
        },
        showEvents: { description: 'Liste der Schaltzeiten anzeigen.' },
        showSpecialDaysButton: {
            description:
                'Taste "Ausnahmetage" unten neben "+ Ereignis" (Standard an, nur sichtbar wenn holidaysDp oder vacationDp gesetzt ist). Beschriftet mit dem, was ansteht ("Urlaub heute", "Urlaub bis 18.10.", "Feiertag 24.12."), hervorgehoben solange heute ein Sondertag ist. Öffnet im Frontend ein Popup, in dem man Urlaubs- und Feiertage per Datumswähler in die Listen-DPs einträgt. Im eigenen Raster: Komponente "special-days" (bzw. "special-days-sm" klein), "actions" = + Ereignis und Ausnahmetage nebeneinander.',
        },
        holidaysEditable: {
            description:
                'Feiertagsliste (holidaysDp) im Frontend-Popup bearbeitbar (Standard true). false = nur Anzeige. Ein DP mit Boolean-Wert wird nie überschrieben.',
        },
        vacationEditable: {
            description:
                'Urlaubsliste (vacationDp) im Frontend-Popup bearbeitbar (Standard true). false = nur Anzeige. Ein DP mit Boolean-Wert wird nie überschrieben.',
        },
    },
    countdown: {
        source: {
            description:
                'Woher die Restzeit kommt: "aura" = der Adapter führt den Countdown (Standard, alle Tasten aktiv); "datapoint" = nur Anzeige eines fremden Datenpunkts (datapoint des Widgets), Tasten ausgeblendet.',
        },
        dpKind: {
            description:
                'Nur source "datapoint": was der Datenpunkt enthält — "remaining-ms" (Restzeit in ms), "remaining-s" (Sekunden) oder "end-ts" (Endzeitpunkt als Epoch ms oder s, z. B. mytime.0.Countdowns.<n>.end).',
        },
        durationSec: {
            description:
                'Startwert des Countdowns in Sekunden. ±-Tasten, Vorgaben und Kommandos (+N, -N, =N) ändern die laufende Einstellung, ohne diese Option zu überschreiben.',
        },
        stepSec: { description: 'Sekunden, die eine ±-Taste hinzufügt bzw. abzieht (Standard 60).' },
        presets: {
            description:
                'Vorgaben in Sekunden, als Chips unter den Tasten; ein Tipp setzt die Dauer (=N). Beispiel [300, 900, 3600].',
        },
        targetDp: {
            description:
                'Datenpunkt, den der Adapter am Ende schreibt (und beim Start, wenn valueOnStart gesetzt ist). Läuft ohne offenen Browser weiter.',
        },
        valueOnEnd: {
            description:
                'Wert für targetDp am Ende, als Text; wird zu Boolean/Zahl/Text geparst. Standard "false"; leerer Text "" = nichts schreiben.',
        },
        valueOnStart: {
            description:
                'Wert für targetDp beim Start. Standard "true" — zusammen mit valueOnEnd "false" ergibt das „für N Minuten einschalten“; leerer Text "" = beim Start nichts schreiben (reine Endaktion).',
        },
        stopWritesEnd: {
            description:
                'Stopp schreibt ebenfalls valueOnEnd (Abbruch schaltet zurück). Ohne Angabe: an, solange valueOnStart nicht leer ist.',
        },
        publishRemaining: {
            description:
                'Adapter schreibt remainingMs jede Sekunde, solange der Countdown läuft (für Skripte). Standard aus — die Anzeige braucht es nicht und History-Adapter füllen sich sonst.',
        },
        triggerDp: {
            description:
                'Überwachter Datenpunkt: Wechselt er auf triggerValue, startet der Adapter den Countdown — auch wenn das Gerät per Taster, App oder Skript geschaltet wurde. Meist = targetDp (Steckdose an → nach Ablauf wieder aus); eigene Schreibwerte lösen nicht erneut aus. Nur der Wechsel zählt, der erste Wert nach Adapter-Start nie. Leer = kein Auslöser.',
        },
        triggerValue: {
            description:
                'Wert, auf den triggerDp wechseln muss, als Text; Vergleich als Boolean/Zahl/Text ("true" passt zu true, "1" zu 1). Standard "true".',
        },
        triggerStopOnRevert: {
            description:
                'Verlässt triggerDp den Auslösewert, während der Countdown läuft (z. B. Steckdose von Hand aus), geht er auf idle zurück, ohne valueOnEnd zu schreiben. Standard aus = läuft bis zum Ende weiter.',
        },
        triggerRestart: {
            description:
                'Kommt der Auslösewert erneut, während der Countdown läuft oder pausiert, beginnt die volle Dauer von vorn (Bewegungsmelder, Treppenhauslicht). Standard aus = läuft unverändert weiter.',
        },
        announceText: {
            description:
                'Sprachansage beim Ablauf (#918): Text oder Sounddatei (.mp3/.wav/URL), gesprochen über aura.0.speech.say — der Adapter sagt an, ' +
                'auch wenn kein Dashboard offen ist. {{title}} = Widget-Titel, [[Datenpunkt-ID]] = Wert eines Datenpunkts. Leer = keine Ansage. ' +
                'Unabhängig von targetDp/valueOnEnd: beides geht zusammen.',
        },
        announceTarget: {
            description:
                'Wo angesagt wird: "starter" (Standard) = auf dem Gerät, auf dem Start gedrückt wurde; "all" = alle Geräte; ' +
                '"clients" = die Client-IDs in announceClients. Startet triggerDp oder ein Skript den Countdown, ist kein Gerät bekannt — dann alle.',
        },
        announceClients: {
            description: 'Client-IDs (aura.0.clients.<id>) für announceTarget "clients". Leer = alle Geräte.',
        },
        announceVolume: { description: 'Lautstärke der Ansage 0–100. Leer = speech.volume des Geräts.' },
        announceInterrupt: {
            description: 'Laufende Ansage abbrechen und die Warteschlange leeren, bevor angesagt wird.',
        },
        format: {
            description:
                'Ziffernformat: "auto" (mm:ss unter einer Stunde, sonst hh:mm:ss), "hms" (immer hh:mm:ss), "ms" (Minuten gesamt), "hm" (hh:mm, Sekunden aufgerundet).',
        },
        showDays: {
            description: 'Ab 24 h die Tage vor die Ziffern stellen ("2d 03:04:05") statt die Stunden weiterzuzählen.',
        },
        digitSize: { description: 'Schriftgröße der Ziffern in px; 0 = passt sich der Kachelbreite an.' },
        presetFontSize: {
            description: 'Schriftgröße der Vorgaben-Chips in px; der Innenabstand wächst mit. Leer = 10.',
        },
        stateFontSize: { description: 'Schriftgröße des Status-Texts in der Titelzeile in px. Leer = 10.' },
        showProgress: { description: 'Fortschrittsbalken unter den Ziffern (Restanteil der eingestellten Dauer).' },
        showControls: { description: 'Tasten Start/Pause und Stopp anzeigen.' },
        showStep: { description: '±-Tasten anzeigen (Schritt = stepSec).' },
        showPresets: { description: 'Vorgaben-Chips anzeigen.' },
        endedText: { description: 'Text statt 00:00 nach Ablauf, z. B. "Fertig". Leer = 00:00 bleibt stehen.' },
        stateBaseId: {
            description:
                'Objektpfad aura.0.countdowns.<key>, unter dem der Adapter config, cmd, state, endTs, remainingMs und durationMs führt. Wird beim ersten Rendern vergeben — nicht setzen. In Popup-Ansicht/Gerätekarte mit Platzhalter im targetDp (z. B. {{dp}}) läuft je Gerät ein eigener Countdown unter <key>_<hash>.',
        },
    },
    trashSchedule: {
        hiddenNames: { description: 'Tonnen, die nicht angezeigt werden.' },
        maxEntries: {
            description:
                'Höchstens so viele Abholtermine anzeigen (die nächsten, nach ausgeblendeten Tonnen). 0 = alle.',
        },
        iconMap: { description: 'Zuordnung von Tonnennamen zu Icons.' },
        showNames: { description: 'Tonnennamen anzeigen.' },
        showDays: { description: 'Verbleibende Tage anzeigen.' },
        showDot: { description: 'Farbpunkt je Tonne anzeigen.' },
        dotSize: { description: 'Größe des Farbpunkts in px.' },
        dateFormat: { description: 'Datumsformat der Abholtermine.' },
        binSize: { description: 'Größe einer Tonnenkachel in px.' },
        listBinSize: { description: 'Größe einer Tonnenkachel im Listenlayout in px.' },
        nameFontSize: {
            description:
                'Schriftgröße des Tonnennamens in px. Leer = 12 (Layouts list/compact, wie die Liste) bzw. 10.',
        },
        daysFontSize: { description: 'Schriftgröße der Tagesangabe in px. Leer = 12 (Layouts list/compact) bzw. 10.' },
        dateFontSize: { description: 'Schriftgröße des Datums in px. Leer = 11 (Layouts list/compact) bzw. 9.' },
        valign: {
            description:
                'Vertikale Position der Einträge im Layout compact, wenn das Widget höher ist als die Liste: top, middle (Standard) oder bottom.',
        },
    },
    payback: {
        // Eigene Schriftgrößen je Element (px, mit der Schriftskalierung skaliert). Leer = Größe des
        // Layouts. Im Layout dial (Ring) wachsen die Texte ohne eigene Größe mit dem Widget.
        percentFontSize: {
            description:
                'Schriftgröße der Prozentangabe in px (Layouts default, card, compact: Standard 14; dial: wächst mit dem Ring). Leer = Größe des Layouts.',
        },
        valueFontSize: {
            description:
                'Schriftgröße des Betrags in px: bisher gespart (default/card: 24; dial: Zeile unter der Prozentzahl) bzw. der Einzelwert im Layout minimal (30). Leer = Größe des Layouts.',
        },
        totalFontSize: {
            description:
                'Schriftgröße der Gesamtzeile „von … €“ in px (default/card: 12; dial: wächst mit dem Ring). Leer = Größe des Layouts.',
        },
        dateFontSize: {
            description:
                'Schriftgröße der Datumszeile („bezahlt ca. …“, Jahr im Layout compact) in px (default/card/compact/history: 12; dial: wächst mit dem Ring). Leer = Größe des Layouts.',
        },
        detailFontSize: {
            description:
                'Schriftgröße der Detailzeilen (Aufteilung, Energie, Rendite, Restbetrag, Extras) in px, Layouts default und card. Leer = 12.',
        },
        labelFontSize: {
            description: 'Schriftgröße der Beschriftungen und der Fußzeile im Layout minimal in px. Leer = 12.',
        },
    },
    carousel: {
        items: { description: 'Die Elemente des Karussells.' },
        mode: { description: 'Was das Karussell zeigt.' },
        snap: { description: 'Beim Blättern auf ganze Elemente einrasten.' },
        maxItemWidth: { description: 'Größte Breite eines Elements in px.' },
        labelAlign: { description: 'Ausrichtung der Beschriftung.' },
        hideScrollbar: { description: 'Bildlaufleiste ausblenden.' },
        shakeOnOpen: { description: 'Beim Öffnen kurz anrucken, um die Wischbarkeit zu zeigen.' },
        autoRotateInterval: { description: 'Wartezeit beim automatischen Weiterblättern in Sekunden.' },
        autoRotateSpeed: { description: 'Dauer des Übergangs beim automatischen Blättern in ms.' },
    },
    energyflow: {
        nodes: {
            description:
                'Die Knoten rund um das Haus, je ein Leistungs-Datenpunkt. role: source (PV, fließt ins Haus), grid (positiv = Bezug), battery (positiv = Entladen), consumer (fließt hinaus). side: top/bottom/left/right, leer = nach Rolle (source oben, grid rechts, battery links, consumer unten); auf einer Seite gilt die Listenreihenfolge. parent = id eines anderen Knotens: der Knoten hängt dahinter statt am Haus (Unterverteilung → Herd, Wechselrichter → PV-Strings, Wallbox → Auto), wird auf dessen Seite eine Reihe weiter außen gezeichnet und zählt nicht zur Haussumme; nur eine Ebene. Ein Knoten mit Knoten dahinter darf powerDatapoint leer lassen = deren Summe; mit eigenem Datenpunkt zeigt showRest die Differenz als Zeile „Rest“. socDatapoint zeichnet einen Ladestand-Ring, energyDatapoint/energy2Datapoint sind Tageszähler (Wh/kWh). Ohne evcc nutzbar; evcc-Ladepunkte sind consumer mit powerDatapoint <evcc>.loadpoint.N.status.chargePower. Eigene Farbe je Knoten: color (grid: Bezug), colorExport (grid: Einspeisung). Layout "water" (Wasserfluss): dieselben Knoten als Rohre mit Durchfluss statt Leistung (l/min, l/h, m³/h aus common.unit), socDatapoint = Füllstand, Tageswerte in l/m³; Anzeigeeinheit options.flowUnit (l/min, l/h, m³/h). Klick je Knoten: clickAction (Popup oder Sprung zu einem Tab, dieselben Arten wie options.clickAction) und popup (Titel, Größe …); ohne eigene Aktion gilt die des Widgets.',
        },
        homePowerDatapoint: {
            description:
                'Hausverbrauch in der Mitte (W/kW). Leer = Summe aus source + grid + battery, also alles, was ins Haus fließt (Knoten mit parent zählen nicht, sie stecken im Elternknoten).',
        },
        homeEnergyDatapoint: { description: 'Tageszähler des Hausverbrauchs (Wh/kWh), unter dem Wert im Haus.' },
        homeClickAction: {
            description:
                'Klick auf das Haus in der Mitte: dieselben Arten wie options.clickAction (Popup oder Sprung zu einem Tab), {dp} = homePowerDatapoint. Leer = Klick-Aktion des Widgets.',
        },
        homePopup: {
            description:
                'Popup-Einstellungen zu homeClickAction (title, width, height, fullscreen …), Felder wie popup eines Knotens.',
        },
        powerUnit: {
            type: 'string',
            enum: ['kW', 'W', 'auto'],
            default: 'kW',
            description: 'Einheit aller Leistungswerte: "kW" (Standard), "W" oder "auto" (unter 1000 W in Watt).',
        },
        flowUnit: {
            type: 'string',
            enum: ['l/min', 'l/h', 'm³/h'],
            default: 'l/min',
            description: 'Nur Layout "water": Einheit aller Durchflüsse, leer = l/min.',
        },
        sizeScale: { description: 'Skaliert das ganze Diagramm (Standard 1).' },
        diagramVAlign: {
            type: 'string',
            enum: ['top', 'center', 'bottom'],
            default: 'top',
            description:
                'Vertikale Position des Diagramms in einer Kachel, die höher ist als das Diagramm: oben (Standard), mittig oder unten.',
        },
        diagramHAlign: {
            type: 'string',
            enum: ['stretch', 'left', 'center', 'right'],
            default: 'stretch',
            description:
                'Horizontale Position: "stretch" (Standard) verteilt die Knoten über die ganze Breite; left/center/right halten das Diagramm auf seiner natürlichen Breite und setzen es links, mittig oder rechts.',
        },
    },
    evcc: {
        evccPrefix: { description: 'Objektpfad der evcc-Instanz, z. B. "evcc.0".' },
        loadpointCount: {
            description:
                'Anzahl der Ladepunkte für die Karten. Das Layout "bar" liest unabhängig davon alle Ladepunkte der evcc-Instanz.',
        },
        visibleLoadpoints: { description: 'Welche Ladepunkte angezeigt werden.' },
        barGroupLoadpoints: {
            description:
                'Nur Layout "bar": alle Ladepunkte unter einer gemeinsamen Klammer wie in evcc (Standard an). Icon: nur Heizungen = Flamme, nur Fahrzeuge = Auto, gemischt = Stecker.',
        },
        barConsumers: {
            description:
                'Geräte mit eigener Leistungsmessung (z. B. Messsteckdose). Layout "bar": eigene Klammer unter dem Balken; mit inHome (Standard true) wird ihre Leistung vom Hausverbrauch abgezogen, weil evccs homePower sie schon enthält. Layout "rail" (und Zelle flow-rail im Layout custom): eigener Knoten unter dem Haus, in Listenreihenfolge.',
        },
        railLoadpointCards: {
            description:
                'Nur Layout "rail" mit evcc-Instanz: Ladepunkt-Karten (Lademodus, Ziel-SoC) unter dem Diagramm anzeigen (Standard true). false = nur das Diagramm.',
        },
        showLoadpoints: { description: 'Ladepunkte anzeigen.' },
        showBattery: { description: 'Hausspeicher anzeigen.' },
        pvPowerDatapoint: { description: 'Datenpunkt der PV-Erzeugung; ueberschreibt die Datenquelle (Watt).' },
        homePowerDatapoint: {
            description:
                'Datenpunkt des Hausverbrauchs; ueberschreibt die Datenquelle (Watt). Leer und keine evcc-Instanz mit homePower: das Widget rechnet PV + Netz + Batterie − Ladepunkte (z. B. Shelly 3EM, der nur das Netz misst).',
        },
        gridPowerDatapoint: {
            description: 'Datenpunkt der Netzleistung; ueberschreibt die Datenquelle (Watt, positiv = Bezug).',
        },
        batteryPowerDatapoint: { description: 'Datenpunkt der Speicherleistung (Watt, negativ = laden).' },
        batteryPowerInvert: {
            description: 'Vorzeichen von batteryPowerDatapoint umkehren, fuer Datenpunkte mit positiv = laden.',
        },
        batterySocDatapoint: { description: 'Datenpunkt des Speicherladestands.' },
        sourceAdapter: { description: 'Instanz, aus der die Datenpunkte automatisch zugeordnet wurden (z.B. sma.0).' },
        powerUnit: {
            type: 'string',
            enum: ['kW', 'W', 'auto'],
            default: 'kW',
            description:
                'Einheit aller Leistungswerte: "kW" (Standard), "W" (immer ganze Watt) oder "auto" (unter 1000 W in Watt, sonst kW).',
        },
        socDecimals: {
            type: 'number',
            enum: [0, 1, 2],
            default: 0,
            description:
                'Nachkommastellen der Ladestände von Hausspeicher und Fahrzeugen in allen Layouts (Standard 0). Das Ladelimit bleibt ganzzahlig.',
        },
        autoScale: { description: 'Darstellung automatisch an die Kachelgröße anpassen.' },
        autoScaleMin: { description: 'Untere Grenze der automatischen Skalierung.' },
        autoScaleMax: { description: 'Obere Grenze der automatischen Skalierung.' },
        headerScale: { description: 'Skaliert die Kopfzeile.' },
        flowScale: { description: 'Skaliert die Energieflussgrafik.' },
        loadpointScale: { description: 'Skaliert die Ladepunkte.' },
        mainScale: { description: 'Skaliert den Hauptbereich.' },
        tariffScale: { description: 'Skaliert die Tarifanzeige.' },
    },
    // These belong to the DYNAMIC list: the static one never read them. They sat
    // under `list` because the option reader followed an import into
    // AutoListWidget and attributed its reads to the static list — twenty options
    // the schema advertised and the widget ignored (verified in the browser).
    list: {
        labelFontSize: {
            description:
                'Schriftgröße aller Zeilennamen in px. Leer = Größe der Darstellung. Eine Zeile mit eigenem entries[].fontSize gewinnt, eine Bedingung (Ziel name, fontSize) gewinnt über beides.',
        },
        valueFontSize: {
            description:
                'Schriftgröße aller Zeilenwerte in px (auch Pills/Texte der Bedienelemente). Leer = Größe der Darstellung. Eine Zeile mit eigenem entries[].valueFontSize gewinnt, eine Bedingung (Ziel value, fontSize) gewinnt über beides.',
        },
    },
    autolist: {
        labelFontSize: {
            description:
                'Schriftgröße aller Zeilennamen in px. Leer = Größe der Darstellung. Eine Zeile mit eigenem entries[].fontSize gewinnt, eine Bedingung (Ziel name, fontSize) gewinnt über beides.',
        },
        valueFontSize: {
            description:
                'Schriftgröße aller Zeilenwerte in px (auch Pills/Texte der Bedienelemente). Leer = Größe der Darstellung. Eine Zeile mit eigenem entries[].valueFontSize gewinnt, eine Bedingung (Ziel value, fontSize) gewinnt über beides.',
        },
        hideUnreachable: {
            description:
                'Zeilen ausblenden, deren Gerät sich als nicht erreichbar meldet (UNREACH/offline = true bzw. available/reachable/online = false im Kanal oder im Gerät darüber). Live: die Zeile kommt wieder, sobald das Gerät antwortet. Geräte ohne solchen Datenpunkt bleiben sichtbar. Wirkt vor allen Filtern und auf die Anzahl.',
        },
        hideAliasWithoutTarget: {
            description:
                'alias.*-Zeilen ausblenden, deren Alias-Ziel (common.alias.id bzw. read) nicht existiert. Alle 5 Minuten neu geprüft. Für dauerhaft ausgeschlossene Einträge stattdessen excludeIds.',
        },
        entryIcon: { description: 'Icon, das alle Zeilen ohne eigenes Icon bekommen.' },
        entryIconColor: { description: 'Farbe des Zeilen-Icons.' },
        entryIconSize: { description: 'Größe des Zeilen-Icons in px.' },
        showEntryLastChange: { description: 'Letzte Änderung je Zeile anzeigen.' },
        entryLastChangeSource: {
            description:
                "Zeitstempel der Zeile bei showEntryLastChange: 'lastChange' (lc, Standard) oder 'lastUpdate' (ts, letzte Aktualisierung).",
        },
        noRoomLabel: {
            description: 'Überschrift für Zeilen ohne Raum. Leer = „Ohne Raum“ bzw. „No room“ (Sprache des Frontends).',
        },
        roomHeaderBg: { description: 'Hintergrundfarbe der Raumüberschrift.' },
        roomHeaderColor: { description: 'Textfarbe der Raumüberschrift.' },
        roomHeaderFontSize: { description: 'Schriftgröße der Raumüberschrift in px.' },
        subDpTemplate: { description: 'Vorlage für die Zweitzeile, z. B. ein Batterie- oder Verbrauchs-DP.' },
        subDpTemplateHideMissing: { description: 'Zeilen ohne passenden Zweitzeilen-DP ohne Zweitzeile zeigen.' },
    },
    menu: {
        menuMode: {
            enum: ['section', 'tab', 'overview'],
            description:
                '"section" listet die Bereiche des Layouts, "tab" die Tabs des aktuellen Bereichs, "overview" alle ' +
                'Bereiche als Gruppen mit ihren Tabs als Chips — die automatische Übersichtsseite (#669); Klick auf ' +
                'einen Chip springt in diesen Tab, auch in einem anderen Bereich.',
        },
        hiddenItems: {
            description:
                'Abgewählte Einträge (IDs, Slugs werden ebenfalls erkannt): Bereiche bei "section" und "overview" (dort entfällt die ganze Gruppe), ' +
                'Tabs bei "tab". Als hidden markierte Bereiche/Tabs fehlen, außer showHidden ist an.',
        },
        showHidden: {
            description:
                'Auch als hidden markierte Bereiche und Tabs auflisten (alle Modi). Typisch: Raum-Tabs aus der ' +
                'Tab-Leiste ausblenden und nur über ein Menü auf einem Übersichts-Tab erreichbar machen (#892). ' +
                'Ausgeblendete Layouts bleiben bei menuSource "all" weg.',
        },
        variant: {
            enum: ['hbar', 'vlist', 'grid', 'pills'],
            description:
                'Anordnung: eine scrollende Zeile, Liste untereinander, Raster mit gridCols oder umbrechende Chips. Wirkt nicht bei menuMode "overview" (immer umbrechende Chips je Gruppe).',
        },
        indicatorStyle: {
            enum: ['text', 'underline', 'filled', 'pills'],
            description:
                'Stil des aktiven Eintrags. "pills" ist bei variant "pills" erzwungen und bei menuMode "overview" der Standard.',
        },
        gridCols: { description: 'Spalten des Rasters, nur bei variant "grid".' },
        showIcons: {
            description:
                'Icons anzeigen: Bereiche ohne eigenes Icon bekommen ein Standard-Icon, Tabs ohne Icon nur Text.',
        },
        showLabels: { description: 'Text der Einträge anzeigen. Bei menuMode "overview" immer an.' },
        showTitle: {
            description:
                'Kopfzeile mit dem Widget-Titel über den Einträgen. Beim Menü standardmäßig AUS — nur true blendet sie ein (#949).',
        },
        showIcon: {
            description:
                'Widget-Icon in der Kopfzeile. Beim Menü standardmäßig AUS — nur true blendet es ein; Größe = iconSize der Einträge (#949).',
        },
        iconSize: { description: 'Icon-Größe der Einträge in px (Standard 18); gilt auch für das Kopfzeilen-Icon.' },
        menuSource: {
            enum: ['layout', 'all'],
            description:
                'Nur bei menuMode "overview": "layout" = Bereiche des aktuellen Layouts, "all" = zusätzlich die Bereiche aller anderen Layouts, je Layout mit dessen Namen als Überschrift.',
        },
        showSearch: {
            description:
                'Nur bei menuMode "overview": Suchfeld über den Gruppen, filtert die Chips live nach Tab- oder Bereichsname; Gruppen ohne Treffer verschwinden.',
        },
        groupTitle: {
            enum: ['iconName', 'name', 'none'],
            description:
                'Nur bei menuMode "overview": Titel jeder Bereichs-Gruppe — Icon + Name, nur Name oder kein Titel.',
        },
        chipSize: {
            enum: ['sm', 'md', 'lg'],
            description:
                'Nur bei menuMode "overview": Innenabstand der Tab-Chips (klein, mittel, groß). Die Schrift folgt der Widget-Skalierung.',
        },
    },
};

// Read through hooks/useContentAutoHeight → utils/autoHeight, not off the widget's
// own options binding. Offered for utils/autoHeight AUTO_HEIGHT_TYPES only.
const AUTO_HEIGHT_OPTION = {
    autoHeight: { type: 'boolean', default: false },
    // Only in the phone/tablet stack (StackedLayoutContext, #1053).
    autoHeightMobile: { type: 'boolean', default: false },
};

// Read by the Dashboard's mobile flow (utils/embedMobileHeight), not by the widget (#772).
const EMBED_MOBILE_HEIGHT_OPTIONS = {
    mobileHeight: {
        type: 'string',
        enum: ['aspect', 'rows', 'px'],
        default: 'aspect',
        description:
            'Höhe im schmalen Handy-/Tablet-Fluss: "aspect" (Standard) behält das Seitenverhältnis vom ' +
            'Desktop - richtig für Inhalte, die mit der Breite skalieren. "rows" nimmt die Zeilenhöhe wie am ' +
            'Desktop - richtig für Seiten, die sich selbst umbrechen (Grafana), die das Seitenverhältnis sonst ' +
            'flach drückt. "px" setzt mobileHeightPx.',
    },
    mobileHeightPx: {
        type: 'number',
        default: 300,
        description: 'Feste Höhe in Pixeln im Handy-/Tablet-Fluss, nur bei mobileHeight "px".',
    },
};

// Read through utils/iframeInteraction (resolveIframeInteractionMode), not off the
// widget's own options binding (#527, #773).
const INTERACTION_MODE_TEXT =
    'Klick-Aktion vs. eingebetteter Inhalt: "action" legt eine Sperrschicht über den Inhalt - die ganze ' +
    'Fläche löst die Klick-Aktion aus (z. B. Popup öffnen), Links/Knöpfe im Inhalt sind nicht bedienbar. ' +
    '"content" (Standard) lässt den Inhalt bedienbar und blendet für die Klick-Aktion einen kleinen ' +
    'Aktions-Button ein (ohne Klick-Aktion keinen).';
const INTERACTION_MODE_OPTION = {
    interactionMode: {
        type: 'string',
        enum: ['action', 'content', 'contentOnly'],
        default: 'content',
        description:
            INTERACTION_MODE_TEXT +
            ' "contentOnly" ist veraltet (Klick-Aktion wirkungslos) - nicht setzen; keine Klick-Aktion = clickAction "none".',
    },
};
// Read by the Dashboard (fill-tab overlay) and the popup view (TabEmbedBody), not by the widget.
const FILL_TAB_OPTION = {
    fillTab: {
        type: 'boolean',
        default: false,
        description:
            'Widget füllt den ganzen Tab-Bereich (Overlay statt Rasterplatz, gridPos wird ignoriert). ' +
            'Nur sinnvoll als einziges Widget des Tabs - der Editor sperrt den Schalter sonst. ' +
            'In einer Popup-View (einziges Widget der View) füllt es das Popup: bei popupFullscreen den ' +
            'Bildschirm, bei popupWidth/popupHeight diese Größe, sonst bleibt die entworfene Größe. ' +
            'Bei popupFullscreen füllt ein einzelnes Widget ohne Inhaltshöhe (iFrame, Kamera, Diagramm, Bild …) ' +
            'den Bildschirm auch ohne fillTab (auch per popup-widget); Listen u. ä. behalten ihre Größe.',
    },
    fillTabMargin: {
        type: 'boolean',
        default: false,
        description:
            'Nur mit fillTab: das Widget lässt den Rand frei, den ein Raster-Tab um seine Widgets hat ' +
            '(Abstand zu Menü/Seitenleiste und Bildschirmrand). Im Vollbild-Popup statt randlos mit Popup-Innenabstand und Kartenrahmen. ' +
            'Ohne: randlos über die ganze Fläche (Standard, z. B. für eingebettete Apps).',
    },
    fillTabMarginPx: {
        type: 'number',
        description:
            'Nur mit fillTab + fillTabMargin: Abstand rundum in px (0 = randlos, aber mit Kartenrahmen). ' +
            'Leer = Rand wie ein Raster-Tab (8 px, ab sm 16 px); im Popup ersetzt der Wert den Popup-Innenabstand.',
    },
};
const HTML_INTERACTION_MODE_OPTION = {
    interactionMode: {
        type: 'string',
        enum: ['action', 'content'],
        default: 'content',
        description: INTERACTION_MODE_TEXT,
    },
};

/**
 * Keys the readers cannot see. Group and panels keep their children in a
 * separate store, so the component never reads them off `options`.
 */
export const OPTION_INHERITS = {
    // DeviceCardWidget renders GroupWidget — every group option works on a card (#743).
    devicecard: 'group',
};

/**
 * Types whose status row the WidgetFrame mounts on the card (#792) — the reader
 * never sees the keys there. Keep in sync with STATUS_ROW_FRAME_TYPES in
 * src-vis/components/widgets/StatusBadges.tsx. Descriptions come from KEY_DESCRIPTIONS.
 */
export const STATUS_ROW_FRAME_TYPES = [
    'aircontrol',
    'alarm',
    'button',
    'camera',
    'gauge',
    'evcc',
    'calendar',
    'trash',
    'trashSchedule',
    'map',
    'html',
    'universal',
];
const STATUS_ROW_OPTIONS = {
    batteryDp: { type: 'string', default: '' },
    batteryMode: { type: 'string', enum: ['boolean', 'percent', 'voltage'], default: 'boolean' },
    batteryLowValues: { type: 'string' },
    batteryLowThreshold: { type: 'number', default: 20 },
    batteryLowVoltage: { type: 'number', default: 2.4 },
    batteryColor: { type: 'string' },
    unreachDp: { type: 'string', default: '' },
    reachMode: { type: 'string', enum: ['unreachable', 'available'], default: 'unreachable' },
    reachTrueValues: { type: 'string', default: 'true,1' },
    reachColor: { type: 'string' },
    lockDp: { type: 'string', default: '' },
    lockLockedValues: { type: 'string', default: 'true,1' },
    windowDp: { type: 'string', default: '' },
    windowOpenValues: { type: 'string' },
    windowColor: { type: 'string' },
    showStatusBadges: { type: 'boolean', default: true },
    statusBadgesAlertOnly: { type: 'boolean', default: false },
    statusItems: {},
    statusOrder: {},
    statusPosition: {},
    statusOnEdge: { type: 'boolean', default: false },
};

export const EXTRA_OPTIONS = {
    timer: {
        ...AUTO_HEIGHT_OPTION,
        // Marker of the load migration (utils/headerItems migrateTimerStatusItems), not read by the widget body.
        timerStatusSeeded: {
            type: 'boolean',
            default: false,
            description:
                'Intern, nicht setzen. Zeigt an, dass die Zeitschaltuhr ihre Schaltstatus-Einträge in headerItems ' +
                'einmalig bekommen hat. Eine eingeklappte Zeitschaltuhr (defaultCollapsed) ohne diese Markierung ' +
                'bekommt beim Laden zwei headerItems mit show "collapsed" auf "r1-right": widgetValue "timer:next" ' +
                '(Uhr-Symbol + "06:30 → Ein", "Pausiert" bei abgeschaltetem Hauptschalter) und "timer:target" als chip ' +
                '(Zustand des Ziels, Hand bei Handänderung). Wer selbst eine Zentrale aus eingeklappten Zeitschaltuhren ' +
                'baut, legt genau diese zwei Einträge an; hat headerItems schon einen timer:*-Wert, wird nichts ergänzt.',
        },
    },
    camera: {
        // Read in utils/iframeInteraction (resolveIframeInteractionMode) for the iframe stream
        // view, not through the widget's own options binding.
        interactionMode: {
            type: 'string',
            enum: ['action', 'content', 'contentOnly'],
            default: 'content',
            description:
                'Nur bei Stream-Adressen, die als iframe laufen (.html, z. B. go2rtc webrtc.html): "action" legt eine ' +
                'Sperrschicht über den Stream, die ganze Fläche löst die Klick-Aktion aus; "content" (Standard) lässt die ' +
                'Player-Seite bedienbar. "contentOnly" ist veraltet — nicht setzen.',
        },
        ...FILL_TAB_OPTION,
    },
    shutter: {
        // Read in utils/shutterCommand, shared with the popup and group actions.
        // openDp/closeDp: the meaning stands in WIDGET_OPTION_NOTES.
        openDp: { type: 'string' },
        closeDp: { type: 'string' },
        moveDp: {
            type: 'string',
            description: 'Nur controlMode "move": ein Fahr-DP für Auf und Ab (z. B. KNX-Objekt "Auf/Ab", DPT 1.008).',
        },
        moveUpValue: {
            type: 'string',
            description:
                'Nur controlMode "move": Wert für "Auf" als Text; "true"/"false" und Zahlen werden umgewandelt. Leer = false.',
        },
        moveDownValue: {
            type: 'string',
            description:
                'Nur controlMode "move": Wert für "Ab" als Text; "true"/"false" und Zahlen werden umgewandelt. Leer = true.',
        },
    },
    list: { ...AUTO_HEIGHT_OPTION },
    autolist: { ...AUTO_HEIGHT_OPTION },
    jsontable: { ...AUTO_HEIGHT_OPTION },
    statusoverview: { ...AUTO_HEIGHT_OPTION },
    messages: { ...AUTO_HEIGHT_OPTION },
    adapterlogs: { ...AUTO_HEIGHT_OPTION },
    historytable: { ...AUTO_HEIGHT_OPTION },
    scenes: { ...AUTO_HEIGHT_OPTION },
    automation: { ...AUTO_HEIGHT_OPTION },
    announcements: { ...AUTO_HEIGHT_OPTION },
    webcomponent: { ...AUTO_HEIGHT_OPTION },
    // Read by utils/autoHeight usesContentAutoHeight via the source (#1041).
    mirror: {
        autoHeight: { type: 'boolean' },
        autoHeightMobile: { type: 'boolean' },
        // Read in utils/mirrorSource withSourceSize (Dashboard), not by the widget.
        sizeFromSource: { type: 'boolean', default: false },
    },
    iframe: {
        // Read in hooks/useIframeColorScheme, not through the widget's own
        // options binding.
        iframeColorScheme: {
            type: 'string',
            enum: ['theme', 'device', 'neutral'],
            default: 'theme',
            description:
                'Welche Helligkeit die eingebettete Seite bekommt: "theme" (Standard) gibt das Aura-Theme ' +
                'weiter, "device" überlässt sie der Systemeinstellung des Geräts, "neutral" setzt gar keine - ' +
                'dann scheint die Widget-Karte durch eine Seite ohne eigenen Hintergrund, die Seite selbst ' +
                'bleibt aber hell. Safari und Firefox reichen die Helligkeit durch, Chrome nicht. ' +
                'Ohne Angabe gilt für Energiefluss-erweitert-URLs (/energiefluss-erweitert) "neutral", ' +
                'sonst läge eine weiße Fläche hinter dem Diagramm.',
        },
        ...INTERACTION_MODE_OPTION,
        ...EMBED_MOBILE_HEIGHT_OPTIONS,
        ...FILL_TAB_OPTION,
    },
    image: { ...FILL_TAB_OPTION },
    slideshow: { ...FILL_TAB_OPTION },
    html: {
        ...HTML_INTERACTION_MODE_OPTION,
        ...EMBED_MOBILE_HEIGHT_OPTIONS,
        ...AUTO_HEIGHT_OPTION,
        ...FILL_TAB_OPTION,
    },
    calendar: {
        ...AUTO_HEIGHT_OPTION,
        // Read inside getMultiDayMode(options), i.e. through a parameter rather
        // than the component's own options binding.
        multiDayDisplay: {
            type: 'string',
            enum: ['off', 'span', 'badge', 'both'],
            default: 'both',
            description: 'Wie mehrtägige Termine dargestellt werden.',
        },
        multiDaySplit: {
            type: 'boolean',
            default: false,
            description:
                'Mehrtägige Termine als einen Eintrag je Tag zeigen. Das Badge nennt dann den Tag der Laufzeit ("Tag 2/5").',
        },
    },
    header: {
        subtitle: {
            type: 'string',
            description:
                'Zweite Zeile unter dem Titel, in jedem Stil. Darf Bindings enthalten — {0_userdata.0.Temp}, ' +
                '{id;round(0)}, {{ a + b }} sowie die Kontextvariablen {view} / {wname} (siehe docs/widgets/bindings.md). ' +
                'Das Widget hat keinen eigenen Datenpunkt, {dp} gibt es hier also nicht. Zählt zur Höhe: eine ' +
                'Textzeile mehr, bei langem Text mehrere (aura_measure schätzt den Umbruch aus der Länge).',
        },
        showAccent: {
            description:
                'Strich anzeigen: der Akzentbalken links (default, card, compact, framed) bzw. die Trennlinie ' +
                'rechts vom Titel (minimal). Im Stil default zeichnet ihn nur ein linksbündiger Titel.',
        },
        accentColor: { description: 'Farbe des Strichs. Leer = --header-accent aus dem Theme.' },
        titleUppercase: {
            type: 'boolean',
            default: false,
            description:
                'Titel in Versalien mit weiter Laufweite, in jedem Stil. Aus = Titel so, wie er eingegeben wurde.',
        },
        titleColor: { description: 'Farbe von Titel und Icon. Leer = --header-text aus dem Theme.' },
        subtitleColor: { description: 'Farbe des Untertitels. Leer = --text-secondary aus dem Theme.' },
        titleSize: {
            type: 'number',
            description:
                'Schriftgröße des Titels in px. Leer = Größe des Stils (default/framed 20, compact 16, minimal 12).',
        },
        subtitleSize: { type: 'number', description: 'Schriftgröße des Untertitels in px. Leer = 12.' },
    },
    group: {
        defId: {
            type: 'string',
            description:
                'Verweis auf die Kinderliste in aura-group-defs. Beim Import wird sie aus dem Feld "groupDefs" der ' +
                'Import-JSON angelegt — nicht von Hand vergeben.',
        },
        // Read via isFramelessGroup / groupPitch (utils/groupLayout), not the options binding.
        frameless: {
            type: 'boolean',
            default: false,
            description:
                'Ohne Rahmen (#981): kein Hintergrund, kein Rand, kein Innenabstand. Die Kinder liegen im Raster des ' +
                'Tabs (dessen Zeilenhöhe und Abstand), also bündig mit den Widgets neben der Gruppe; ein Kind mit h ' +
                'Zeilen ist so hoch wie dasselbe Widget außerhalb. Ohne Kopfzeile ist die Gruppe genau so viele ' +
                'Zeilen hoch wie ihre Kinder. Schaltet transparent/transparency und autoShrink ab. Wirkt auch bei ' +
                'devicecard.',
        },
        // Read via groupAutoShrink (utils/groupLayout), not the options binding; the meaning
        // stands in WIDGET_OPTION_NOTES.
        autoShrink: { type: 'boolean', default: false },
    },
    panels: {
        defId: {
            type: 'string',
            description: 'Verweis auf die Kinderliste je Panel-Slide, analog zum Gruppen-Widget.',
        },
    },
    devicecard: {
        defId: {
            type: 'string',
            description:
                'Verweis auf den Aufbau (Kinderliste) in aura-group-defs — wie bei group, aber GETEILT: jede ' +
                'Gerätekarte mit derselben defId zeigt dieselben Kinder, nur mit ihrem eigenen Datenpunkt. Für ' +
                'ein weiteres gleiches Gerät eine Karte mit derselben defId und anderem `datapoint` anlegen, ' +
                'ohne groupDefs. Eine neue defId nur für einen neuen Aufbau (dann mit groupDefs).',
        },
        extraDps: {
            type: 'array',
            items: { type: 'object' },
            description:
                'Weitere Datenpunkte der Karte (#1007), z. B. ein Außenfühler neben dem Gerät: ' +
                '[{ key: "aussen", dp: "hm-rpc.0.XYZ.1.TEMPERATURE" }]. Jeder Eintrag ergibt Platzhalter mit ' +
                'dem Kurznamen als Präfix: {{aussen}} (= dp), {{aussen_name}}, {{aussen_parent}}, ' +
                '{{aussen_parent2}} …, {{aussen_dpname}}, {{aussen_parentname}} … key: nur Buchstaben/Ziffern, ' +
                'mit Buchstabe beginnend, nicht dp/name/parent…/dpname/dpunit. Die Kinder der geteilten ' +
                'Vorlage verwenden die Kurznamen; JEDE Karte mit derselben defId braucht deshalb einen Eintrag ' +
                'mit demselben key und ihrem eigenen dp. Fehlt er, bleibt der Platzhalter unaufgelöst.',
        },
    },

    // ── Umrechnung an bedienbaren Reglern (#682) ─────────────────────────────
    // Gelesen über controlValueTransform(options), also nicht über die eigene
    // Options-Bindung des Widgets — der Reader sieht die Schlüssel sonst nicht.
    // Die Bedeutung steht in WIDGET_OPTION_NOTES: anders als bei Wert-Anzeige,
    // Gauge und Füllstand wirkt die Umrechnung hier in BEIDE Richtungen.
    slider: { valueFactor: { type: 'number', default: 1 }, valueOffset: { type: 'number', default: 0 } },
    knob: { valueFactor: { type: 'number', default: 1 }, valueOffset: { type: 'number', default: 0 } },
    dimmer: { valueFactor: { type: 'number', default: 1 }, valueOffset: { type: 'number', default: 0 } },
    input: { valueFactor: { type: 'number', default: 1 }, valueOffset: { type: 'number', default: 0 } },
};
for (const type of STATUS_ROW_FRAME_TYPES) {
    EXTRA_OPTIONS[type] = { ...STATUS_ROW_OPTIONS, ...(EXTRA_OPTIONS[type] ?? {}) };
}

/**
 * Options every widget accepts, whatever its type.
 *
 * They are read by the WidgetFrame wrapper (components/layout/WidgetFrame.tsx),
 * not by the widget components — which is exactly why the source reader missed
 * them: it walks components/widgets/ only. Left out, a model concludes that only
 * the handful of widgets that happen to read `transparent` themselves can be
 * transparent, and that conditions, badges and click actions do not exist.
 *
 * `ts` is the TypeScript type, resolved by the generator like any other.
 */
export const UNIVERSAL_OPTIONS = {
    titleColor: {
        ts: 'string',
        description:
            'Eigene Farbe des Widget-Titels (CSS-Farbe, var(--token) oder light-dark-Paar), aufgeklappt und ' +
            'eingeklappt. Leer = Farbe des Widgets. Eine Bedingung, die den Titel färbt, gewinnt. Nicht bei group.',
    },
    titleSize: {
        ts: 'number',
        description:
            'Eigene Schriftgröße des Widget-Titels in px (mit der globalen Schriftskalierung). Leer = Größe des ' +
            'Widgets. Ein größerer Titel kann die Kopfzeile höher machen. Nicht bei group.',
    },
    iconColor: {
        ts: 'string',
        description:
            'Eigene Farbe des Widget-Icons (CSS-Farbe, var(--token) oder light-dark-Paar). Leer = Farbe des ' +
            'Widgets (oft vom Zustand abhängig). Eine Bedingung, die das Icon färbt, gewinnt. Nicht bei group.',
    },
    conditions: {
        ts: 'WidgetCondition[]',
        description:
            'Regeln, die Aussehen und Sichtbarkeit des Widgets vom Wert eines Datenpunkts abhängig machen ' +
            '(Farbe, Icon, Titel, Textgröße, ausblenden).',
    },
    badges: {
        ts: 'BadgeDef[]',
        description:
            'Kleine Marker in der Ecke des Widgets, gespeist aus einem Datenpunkt. Der Stil "label" kann ' +
            'Datenpunkte im Text zeigen: "{0_userdata.0.Pool.MaxRun} min".',
    },
    clickAction: {
        ts: 'ClickAction',
        // "Datenpunkt schreiben" stand hier und gibt es nicht: die Union kennt nur
        // Popups und Sprünge. Der Satz schickte Leser auf die Suche nach einer
        // Variante, die es nie gab — siehe TYPE_NOTES.ClickAction für den Ausweg.
        description:
            'Was ein Klick auf das Widget auslöst: ein Popup öffnen oder springen (Tab, Widget, externe URL). ' +
            'Schreibt KEINEN Datenpunkt — dafür ein schreibendes Widget nehmen (chips, Listenzeile mit ' +
            'displayType "momentary"/"switch", enum, httpRequest). Die Varianten stehen unter ClickAction.',
    },
    actionPin: {
        ts: '{ pinCode: string; relock?: "each" | "window" | "leave" | "session"; windowSec?: number; dps?: string[]; actions?: string[]; hideLock?: boolean }',
        description:
            'Bedienschutz: jedes Schreiben des Widgets (Schalter, Button, Regler, Popup) fragt erst eine ' +
            'benannte PIN ab (Admin › Zugriffsschutz). pinCode = Id dieser PIN — das MCP kann PINs nicht ' +
            'anlegen und kennt ihre Ids nicht; nur setzen, wenn der Nutzer die Id nennt. relock: wie lange ' +
            'die Eingabe gilt (Standard "window" = windowSec, Standard 30 s; gilt für alle Widgets mit ' +
            'derselben PIN). dps: nur Schreiben auf diese Datenpunkt-Ids schützen, leer = alles. actions: nur diese ' +
            'benannten Aktionen (switch: on/off; shutter: up/down/stop/position/tilt; dimmer: power/brightness; ' +
            'enum: "value:<Wert>" je Eintrag) — gewinnt über dps. hideLock: ' +
            'kein Schloss-Symbol. Geräte und Benutzer, die an der PIN unter „Ausgenommen“ stehen, werden nicht ' +
            'gefragt (nur im Admin einstellbar). Schützt die Bedienung, nicht den Datenpunkt. Ändert die Höhe nicht.',
    },
    textLines: {
        ts: 'number',
        description:
            'Zeilenumbruch fuer Titel und jeden abgeschnittenen Text: 1 (oder weggelassen) = abschneiden ' +
            'wie bisher, 2..4 = umbrechen und nach so vielen Zeilen kappen. Gilt fuer jeden Widget-Typ. ' +
            'Nicht in aura_measure enthalten, weil die Zusatzhoehe am Text haengt: erst wenn der Text ' +
            'wirklich zu lang ist, kostet jede zusaetzliche Zeile eine Zeilenhoehe (~16 px bei fontScale 1) ' +
            '— das dem gemessenen Mindestwert aufschlagen.',
    },
    transparent: {
        ts: 'boolean',
        description: 'Kartenhintergrund und Rahmen weglassen; das Widget schwebt frei auf dem Dashboard.',
    },
    transparency: {
        ts: 'number',
        description: 'Deckkraft der Karte in Prozent (100 = voll deckend).',
    },
    paddingY: {
        ts: 'number',
        description:
            'Eigener Innenabstand der Karte oben und unten in px (0–64). Leer = Innenabstand des Layouts ' +
            '(widgetPadding, Standard 16). Für schmale Leisten aus Chips/Datumsfeldern 4–8. aura_measure rechnet ' +
            'ihn mit: jede px weniger spart 2 px Kartenhöhe. Wirkungslos bei header (außer framed), group, ' +
            'devicecard, panels, iframe, map, echartsPreset — die zeichnen ohne Innenabstand.',
    },
    paddingX: {
        ts: 'number',
        description:
            'Eigener Innenabstand der Karte links und rechts in px (0–64). Leer = Innenabstand des Layouts. ' +
            'Ändert die Höhe nicht, nur die nutzbare Breite. Wirkungslos bei denselben Typen wie paddingY.',
    },
    textSize: {
        ts: 'number',
        description:
            'Eigene Schriftgröße dieses Widgets in px (8–28): Größe des normalen Texts, alle anderen Texte der ' +
            'Karte samt Titel und Werten wachsen/schrumpfen im selben Verhältnis (12 = alles um 12/14 kleiner). ' +
            'Leer = 14. Die Schriftskalierung von Layout/Bereich wirkt zusätzlich; Symbole, Schalter und ' +
            'Innenabstand bleiben gleich. Für ein Widget, dessen Text zu groß oder zu klein ist, ohne die ' +
            'Schrift global zu ändern. aura_measure rechnet sie mit. Auf einer Gruppe gilt sie für alle Kinder. Wirkungslos bei ' +
            'Typen mit eigener Schriftgröße: payback (percentFontSize, valueFontSize, totalFontSize, dateFontSize, ' +
            'detailFontSize, labelFontSize), calendar (calFontScale), jsontable/historytable/adapterlogs/adapterstatus (fontSize), ' +
            'weather (fontScale), feed als ticker (fontSize). Beim mirror nicht einstellbar: er übernimmt sie beim ' +
            'Auswählen vom Ziel-Widget.',
    },
    styleOverride: {
        ts: 'Record<string, string>',
        description: 'CSS-Variablen nur für dieses Widget, z. B. { "--accent": "#f00" }.',
    },
    cssClass: {
        ts: 'string',
        description:
            'Eigene CSS-Klassennamen der Widget-Karte (#1083), mehrere durch Leerzeichen getrennt, z. B. ' +
            '"kachel-gross wichtig". Landen zusätzlich zu .aura-widget-<id> und .aura-widget-type-<typ> am ' +
            'Element .aura-widget, damit Custom CSS (Theme/Layout) ein Widget oder mehrere gemeinsam ansprechen ' +
            'kann. Ungültige Namen werden ignoriert. Ändert ohne passendes Custom CSS nichts.',
    },
    bgImage: {
        ts: 'BackgroundImage',
        description:
            'Hintergrundbild der Karte, liegt über der Hintergrundfarbe und unter dem Inhalt. Mit ' +
            'transparent: true zeigt die Karte nur das Bild. Quellen wie beim image-Widget (URL, ' +
            '/vis.0/…-Pfad, aura-file:, data:) oder statt eines Bildes eine CSS-Farbe (red, #e66465, rgba(…)) bzw. ein Verlauf (linear-gradient(#e66465, #9198e5), radial-gradient(…)). Mit dp liefert ein Datenpunkt das Bild (URL, Pfad oder ' +
            'Base64, z. B. Kamera-Snapshot); src bleibt dann der Rückfall, solange der DP leer ist. Für Text auf hellen Bildern dim setzen (30–50). Nicht beim ' +
            'Abschnittstitel "header" ohne Layout "framed" — der hat keine Karte.',
    },
    showLastChange: {
        ts: 'boolean',
        default: false,
        description:
            'Zeigt klein unten in der Karte, wann sich der Datenpunkt zuletzt geändert hat, relativ ' +
            '("vor 2 Minuten", alle 10 s neu). Quelle ist der Datenpunkt des Widgets oder ' +
            'lastChangeDatapoint. Bei eingeklapptem Widget ausgeblendet. Kostet keine Rasterhöhe: die ' +
            'Zeile liegt absolut am unteren Rand (8 px Schrift) und kann dort Inhalt überdecken — kein ' +
            'Zuschlag in aura_measure.',
    },
    lastChangeSource: {
        ts: "'lastChange' | 'lastUpdate'",
        default: 'lastChange',
        description:
            "Welcher Zeitstempel bei showLastChange erscheint: 'lastChange' (Standard) = letzte " +
            "Wertänderung (lc), 'lastUpdate' = letzter Schreibzugriff (ts), auch wenn der Wert gleich " +
            "blieb. Für Werte, die ein Skript oder Adapter regelmäßig schreibt (Live-Daten), 'lastUpdate' nehmen.",
    },
    lastChangePosition: {
        ts: "'left' | 'center' | 'right'",
        default: 'left',
        description: 'Ausrichtung der showLastChange-Zeile: left (Standard), center oder right.',
    },
    lastChangeDatapoint: {
        ts: 'string',
        description:
            'Datenpunkt-Id, deren Zeitstempel showLastChange zeigt. Leer = der Datenpunkt des Widgets. ' +
            'Pflicht für Widgets ohne eigenen Datenpunkt (universal, group, panels …): ohne sie ' +
            'erscheint dort nichts. Gewinnt gegen den Datenpunkt des Widgets — in Kindern einer ' +
            'Gerätekarte daher {{parent}}.… statt einer festen Id, sonst zeigen alle Karten denselben Zeitstempel.',
    },
    fullscreenWidget: {
        ts: 'boolean',
        description:
            'Blendet einen Knopf in die Ecke der Karte ein, der das Widget bildschirmfüllend öffnet ' +
            '(Esc oder das Kreuz schließt wieder). Auf Touch-Geräten dauerhaft sichtbar, mit Maus erst ' +
            'beim Überfahren. Nicht bei "camera" und "echartsPreset" — die bringen ihr eigenes Vollbild mit. ' +
            'Beim "iframe" ist die Seite im Vollbild immer bedienbar, auch mit interactionMode "action".',
    },
    fullscreenPosition: {
        ts: "'tr' | 'tl' | 'br'",
        description:
            'Ecke des Vollbild-Knopfes: "tr" rechts oben (Standard), "tl" links oben, "br" rechts unten. ' +
            'Umstellen, wenn das Widget dort selbst etwas zeichnet — viele Typen setzen ihren aktuellen ' +
            'Wert rechts neben den Titel.',
    },
    fullscreenScreen: {
        ts: 'boolean',
        description:
            'Nur zusammen mit fullscreenWidget: Das Vollbild füllt den ganzen Bildschirm über die ' +
            'Vollbild-Schnittstelle des Browsers (Adressleiste und Taskleiste verschwinden), nicht nur das ' +
            'Browserfenster. Esc oder das Kreuz beenden beides. War die Seite schon im Vollbild (F11, ' +
            'Kiosk-App), bleibt sie es auch nach dem Schließen. Wo der Browser das nicht erlaubt ' +
            '(iPhone, manche WebViews), öffnet das Widget wie ohne die Option im Fenster.',
    },
    defaultCollapsed: {
        ts: 'boolean',
        description:
            'Widget startet eingeklappt: die Karte zeigt nur Icon und Titel in einer Zeile, ein Tipp darauf ' +
            'klappt den Inhalt aus, die Widgets darunter rücken nach (im Editor nur zusammen mit ' +
            'collapseInEditor). Ausgeklappt sitzt ein Einklapp-Knopf in der Ecke collapsePosition. Die Gruppe ' +
            'behält ihre eigene Kopfzeile mit Pfeil. Nicht bei "header" und nicht für Kinder einer Gruppe. ' +
            'Eingeklappt belegt die Karte nur die Kopfzeile mit schmalem Innenabstand (fest 10 px oben und ' +
            'unten, unabhängig vom Innenabstand des Dashboards, mindestens 40 px hoch — so flach wie eine ' +
            'eingeklappte Gruppe, bei Standardraster zwei Zeilen) — die gespeicherte Höhe gilt ausgeklappt.',
    },
    collapsePosition: {
        ts: "'tr' | 'tl' | 'br'",
        description:
            'Ecke des Einklapp-Knopfes bei defaultCollapsed: "tr" rechts oben (Standard), "tl" links oben, ' +
            '"br" rechts unten. Teilt er sich die Ecke mit dem Vollbild-Knopf, rückt er eine Stelle nach innen.',
    },
    clickActionIcon: {
        ts: 'boolean',
        description:
            'Symbol-Knopf in der Kartenecke, der die Klick-Aktion ausführt und zeigt, dass es eine gibt ' +
            '(dauerhaft sichtbar, auch eingeklappt rechts in der Kopfzeile). Standard: aus — mit true einschalten, ' +
            'egal ob clickAction am Widget oder aus dem Popup-Standard des Typs kommt. ' +
            'Bei "iframe" mit bedienbarem Inhalt immer da.',
    },
    clickActionIconPosition: {
        ts: "'tr' | 'tl' | 'br'",
        description:
            'Ecke des Klick-Aktions-Symbols: "tr" rechts oben (Standard), "tl" links oben, "br" rechts unten. ' +
            'Es sitzt innen neben Vollbild- und Einklapp-Knopf, wenn die dieselbe Ecke belegen.',
    },
    clickActionIconName: {
        ts: 'string',
        description:
            'Eigenes Symbol (Iconify-Id wie "mdi:chart-line" oder Lucide-Name). Ohne: Pfeil für Sprünge, ' +
            'externer Link für URLs, Mauszeiger für Popups.',
    },
    iconPlace: {
        ts: "'lead' | 'beforeTitle' | 'afterTitle' | 'trail' | 'r1-center' | 'r2-left' | 'r2-center' | 'r2-right'",
        description:
            'Wo die Titelzeile das Widget-Symbol zeigt: "lead" links außen (Standard), "beforeTitle" direkt ' +
            'vor dem Titel, "afterTitle" direkt dahinter, "trail" ganz rechts (hinter den Kopfzeilen-Werten), ' +
            '"r1-center" in der Mitte von Zeile 1 (neben den Elementen auf r1-center; bei zentriertem Titel direkt ' +
            'davor), "r2-left"/"r2-center"/"r2-right" in der zweiten Kopfzeile (steht der Titel dort in derselben ' +
            'Spalte, direkt vor ihm). Ein Symbol auf r2-* öffnet Zeile 2 und kostet wie ein Element dort eine ' +
            'Kopfzeile Höhe (Zuschlag "headerRow2"). ' +
            'Gilt aufgeklappt in Layouts mit eigener Titelzeile (meist "default") und in der eingeklappten ' +
            'Kopfzeile; bei zentriertem Titel wird Symbol + Titel gemeinsam zentriert.',
    },
    titleRow: {
        ts: '2',
        description:
            '2 = der Titel steht in der zweiten Kopfzeile (links/Mitte/rechts nach titleAlign, zwischen den ' +
            'Elementen auf r2-*); ein Symbol mit iconPlace "beforeTitle"/"afterTitle" wandert mit, "lead"/"trail" ' +
            'bleibt in Zeile 1. Kostet wie ein Element auf r2-* eine Kopfzeile Höhe (Zuschlag "headerRow2", ' +
            'beides zusammen nur einmal). Weglassen = Zeile 1. Wirkt in Layouts mit eigener Titelzeile und ' +
            'in der eingeklappten Kopfzeile.',
    },
    headerItems: {
        ts: 'WidgetHeaderItem[]',
        description:
            'Zusätzliche Werte in der Kopfzeile: je Element eine Quelle (source "dp" = freier Datenpunkt, ' +
            '"widget" = Wert, den das Widget schon hat, z. B. "main", bei Listen "list:sum", bei der Statusübersicht ' +
            '"status:hints" / "status:devices" (auch je Kategorie, "status:battery:devices"), bei der ' +
            'Zeitschaltuhr "timer:target" / "timer:next" / "timer:last" / "timer:enabled" mit eigener Farbe und ' +
            'eigenem Symbol, als Text {timerTarget} {timerNext} {timerLast} {timerEnabled}), "text" = ' +
            'Text mit Bindings wie bei Markern, "action" = das Klick-Aktions-Symbol auf diesem Platz statt in ' +
            'der Kartenecke) und ein Platz (slot): "r1-left" am linken Ende der Titelzeile, "r1-center"/"r1-right" neben dem Titel, ' +
            '"r2-left"/"r2-center"/"r2-right" in einer zweiten Zeile, die nur erscheint, wenn dort etwas liegt. ' +
            'Bei titleAlign "center" steht der Titel in der Kartenmitte und "r1-center" direkt daneben ' +
            '(titleSide "after" = rechts, Standard, "before" = links); unter dem Titel = slot "r2-center". ' +
            'chip true zeichnet ein Element als Pille mit getöntem Hintergrund (wie der Zähler-Chip der Statusübersicht); ' +
            'Hinweis-Zahlen der Statusübersicht ohne color färben sich nach Schwere (grün/orange/rot). ' +
            'Mehrere Elemente je Platz stehen nebeneinander. show: "always" (Standard), "collapsed" (nur ' +
            'eingeklappt, defaultCollapsed), "expanded". Aufgeklappt stehen die Elemente in der Titelzeile des ' +
            'Widgets; in Layouts ohne eigene Titelzeile (compact, card, minimal, custom) legt der Rahmen Zeile 1 auf die Höhe des Titels und Zeile 2 unter den Inhalt. ' +
            'Eine belegte Zeile 2 kostet eine Kopfzeile Höhe (aura_measure rechnet sie als Zuschlag "headerRow2"). ' +
            'clauses (+ logic) blenden ein Element nur ein, solange die Bedingung gilt — gleiche Klauseln wie bei ' +
            'Markern, leerer datapoint = eigener Wert, bei Listen auch "{list:active}" usw. ' +
            'icon setzt ein Symbol vor den Text, iconSize dessen Größe in px (Standard 13), iconColor dessen ' +
            'Farbe (Standard = color, die Textfarbe), textSize die ' +
            'Schriftgröße in px (Standard 12); größere Werte machen die Kopfzeile höher. ' +
            'Typische Nutzung: den wichtigsten Wert neben den Titel stellen, statt eine zweite Kachel zu bauen.',
    },
    collapseGroup: {
        ts: 'string',
        description:
            'Nur zusammen mit defaultCollapsed: Kopplungsgruppe (frei gewählter Name). Einklappbare Widgets ' +
            'mit gleichem Namen reagieren aufeinander, wenn eines auf- oder zugeklappt wird (Verhalten: ' +
            'collapseGroupMode). Gilt auch für Gruppen-Widgets, nicht für Kinder einer Gruppe. Leer = keine Kopplung.',
    },
    collapseGroupMode: {
        ts: "'exclusive' | 'together'",
        description:
            'Nur mit collapseGroup: "exclusive" (Standard) klappt beim Ausklappen dieses Widgets alle anderen ' +
            'der Gruppe zu (immer nur eines offen, Akkordeon); "together" klappt alle anderen mit auf und ' +
            'wieder zu. Es entscheidet das Widget, das angetippt wurde.',
    },
    collapseInEditor: {
        ts: 'boolean',
        description:
            'Nur zusammen mit defaultCollapsed: auch der Editor zeigt das Widget eingeklappt (Kopfzeile, ' +
            'Klick klappt zum Bearbeiten aus). Ohne diese Option bleibt es im Editor immer ausgeklappt. ' +
            'Die gespeicherte Höhe bleibt in beiden Fällen unangetastet.',
    },
};

/**
 * Type per option KEY NAME, where the source reader could not work one out.
 *
 * `customGrid` is the case that mattered: it arrived as an untyped `{}`, so the
 * 27 widget types that offer layout "custom" came with no description of what the
 * grid looks like — and a model choosing that layout produced a widget of nine
 * empty cells with nothing to warn it.
 */
export const KEY_TYPES = {
    // The stored value may also be a bare CustomCell[] (legacy 3x3); normalizeGrid
    // accepts both. Describing the current shape is what a generator needs.
    customGrid: 'CustomGridDef',
    // A flag the widget reads as `!!o.muteViaVolume`, so the string 'true' has
    // always worked — and the frontend's Alexa detection wrote exactly that until
    // it was corrected. Declaring it boolean-only made every dashboard that had
    // ever used the Alexa detection unwritable through the MCP, because the
    // validator refuses the whole widget over one option's type.
    muteViaVolume: 'boolean | string',
    // The chart widgets read these through a helper, so only the energy balance (typed) had an enum.
    rangeChipSize: "'sm' | 'md' | 'lg'",
    rangeChipPosition: "'top' | 'bottom'",
    navSize: "'sm' | 'md' | 'lg'",
    navPosition: "'top' | 'bottom'",
    // Shared shapes of the status row, also for the types that get it through EXTRA_OPTIONS.
    statusItems: 'StatusItem[]',
    statusOrder: 'string[]',
    statusPosition: 'StatusPosition',
};

/** Identifiers the readers picked up that are not option keys. */
export const DROP_KEYS = {};

/**
 * A sentence about a whole named TYPE, where the shape alone does not answer the
 * question the reader arrived with.
 *
 * `ClickAction` is the case that mattered: it reached the schema as a bare
 * "object", and even fully expanded the list of kinds does not answer "how do I
 * make a button that writes a datapoint?" — the answer being that a click action
 * cannot, and the widget has to be a different one.
 */
export const TYPE_NOTES = {
    ClimateMetric:
        'Ein weiterer Messwert des Raumklima-Widgets. `id` ist frei wählbar, muss aber innerhalb des Widgets ' +
        'eindeutig sein (sie ist auch der Reihen-Schlüssel im Diagramm). Ohne `slot` steht der Wert im Raster ' +
        'unter den Hauptwerten. Ampelfarben über `thresholds`, Zahl-zu-Text über `valueMap` — passt eine ' +
        'Zuordnung, gewinnt sie über die Schwelle und die Einheit entfällt.',
    ClickAction:
        'Was ein Klick auf das Widget (oder auf eine Listenzeile) auslöst: ein Popup öffnen oder irgendwohin ' +
        'springen. Es gibt bewusst KEINE Variante, die einen Datenpunkt schreibt — wer eine Taste braucht, ' +
        'die einen Wert setzt, nimmt ein Widget, das schreibt: "chips" (chips[]: dp + value, die Szenen-/ ' +
        'Aktionsleiste), eine Listenzeile mit displayType "momentary" (Taster), "switch", "buttons" oder ' +
        '"states", das "enum"-Widget für feste Werte, oder "httpRequest" für einen Webhook. ' +
        'popup-dimmer/-thermostat/-switch/-shutter/-mediaplayer sind Altbestand und werden beim Rendern auf ' +
        'popup-view mit der eingebauten View umgeschrieben; neu immer popup-view mit viewId. ' +
        'link-tab / link-widget brauchen die Ids (layoutId, sectionId, tabId), nicht die slugs — aura_dashboard ' +
        'listet sie, aura_create_tab/_section/_layout nennen die neuen. ' +
        'Die url von link-external und popup-iframe darf Platzhalter enthalten: {dp} = Rohwert des eigenen ' +
        'Datenpunkts (bei Listen der angeklickten Zeile, sonst datapoint des Widgets), {adapter.0.id} = Rohwert ' +
        'eines anderen, {dp}#feld = Feld eines JSON-Werts. Ohne Schema wird http:// ergänzt, mit Platzhaltern ' +
        'kommt nur http/https heraus; leerer Wert = Klick tut nichts. Beispiel IP im Datenpunkt: url "http://{dp}/".',
    RowClickSetting:
        'Was ein Klick auf eine Listenzeile auslöst (rowClickAction / clickAction einer Zeile). Nicht gesetzt = ' +
        'Zeilen sind nicht anklickbar. "auto" leitet das Popup aus der Rolle des Datenpunkts der Zeile ab ' +
        '(Auswahl je Typ unter Admin › Popups › Listenzeilen, sonst Typ-Vorgabe aus Admin › Popups, sonst das eingebaute Zeilen-Popup des Typs "Liste: …" — Licht ' +
        'für switch.light/level.color.*, Schalter, Dimmer, Rollladen, Thermostat, Fensterkontakt, Sensor, Wert —, ' +
        'sonst die allgemeine Datenpunkt-Ansicht). Ein ClickAction-Objekt ' +
        'legt die Aktion fest; { kind: "none" } schaltet eine Zeile gezielt ab. Eine Zeile, die einen Wert ' +
        'schreiben soll, geht so nicht — in der Statusübersicht dafür rowActions, in Listen displayType "momentary".',
    StatusRowAction:
        'Ein Knopf am Zeilenende der Statusübersicht (Layouts default und compact). Schreibt `value` nach ' +
        '`targetDp`; beide dürfen {id} (Datenpunkt der Zeile), {device} (Geräte-Id ohne Kanal/Datenpunkt), ' +
        '{serial} (letztes Segment der Geräte-Id), {name} und {room} enthalten. Beispiel: targetDp ' +
        '"0_userdata.0.Batterien.Befehl", value "gewechselt:{serial}", categories ["battery"], confirm true. ' +
        'targetDp "{id}" schreibt in den Datenpunkt der Zeile selbst: { label: "Aus", targetDp: "{id}", ' +
        'value: "false", categories: ["light"] } schaltet ein eingeschaltetes Licht direkt aus. Ein Knopf ' +
        'erscheint nur an Zeilen, die das Widget gerade zeigt (valueFilter "alerts": nur Auffällige), und nur ' +
        'in den Layouts default und compact.',
};
