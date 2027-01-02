# Szenen

Löst Szenen des ioBroker-Szenen-Adapters (`scenes`) aus. Neue Szenen legst du direkt in Aura an: Geräte wählen, Werte festlegen, fertig. Aura speichert keine eigenen Szenen. Alle liegen als `scene.0.*` im Szenen-Adapter und funktionieren auch in Skripten, Blockly und Alexa.

| Liste | Kacheln | Bearbeiten im Dashboard (`allowEdit`) |
| --- | --- | --- |
| ![](./assets/szenen/runtime.png) | ![](./assets/szenen/kacheln.png) | ![](./assets/szenen/popup.png) |

## Voraussetzung

| | |
| --- | --- |
| Adapter | `scenes` installiert und gestartet; die Instanz findet Aura selbst |

## Szenen verwalten

Im Bearbeiten-Dialog des Widgets, Abschnitt **Szenen verwalten**; **+ Neue Szene** bzw. **⋯** öffnet den Editor. Mit der Option `allowEdit` geht das in vereinfachter Form auch direkt im Dashboard (Bild oben rechts).

| Szenen verwalten | Szene bearbeiten |
| --- | --- |
| ![](./assets/szenen/verwalten.png) | ![](./assets/szenen/editor.png) |

| Im Editor | |
| --- | --- |
| **Icon** | Icon der Szene, in Liste und Kacheln; **×** = Standard. Nur bei in Aura angelegten Szenen |
| Liste links | Geräte der Szene; ziehen = Reihenfolge, in der sie geschaltet werden |
| **Gerät hinzufügen** | Datenpunkt-Suche, mehrere auf einmal |
| **Datenpunkt** | Datenpunkt des Geräts ändern (Eingabe oder Suche) |
| **Wert beim Auslösen** | an/aus, Zahl, Auswahlliste (bei `common.states`) oder Text; **Aktuell: …** übernimmt den momentanen Wert |
| neues Gerät | startet mit seinem aktuellen Wert |
| **Aktuelle Werte** | alle Werte auf den momentanen Zustand der Geräte setzen |
| **Kann ausgeschaltet werden** | Aus-Taste an der Szene; jedes Gerät bekommt zusätzlich einen **Wert beim Ausschalten** |
| **Wert beim Ausschalten** | an/aus startet mit dem Gegenteil, alles andere mit **unverändert** (Gerät bleibt, wie es ist) |
| **🗑** | Szene löschen (mit Rückfrage) |
| **Speichern** | schreibt die Szene in den Szenen-Adapter |

Erlaubt ist jeder beschreibbare Datenpunkt außer `system.*` und `scene.*`.

### Erlaubte Datenpunkte im Dashboard

Im selben Abschnitt: welche Datenpunkte **Gerät hinzufügen** im Dashboard (`allowEdit`) anbietet, z. B. für Haushaltsmitglieder. Leer = alle. Der Editor im Bearbeiten-Dialog bleibt uneingeschränkt.

![](./assets/szenen/erlaubt.png)

| Eintrag | erlaubt |
| --- | --- |
| `hm-rpc.0` (über **Ganze Instanz hinzufügen**) | alle Datenpunkte der Instanz |
| `zigbee.0.0x00158d0001a2b3c4` | ein Gerät mit allem darunter |
| `*.STATE` | jeder Datenpunkt, der auf `.STATE` endet |
| `0_userdata.0.licht*` | alles, was so beginnt |

Die Zahl am Eintrag zeigt, wie viele Datenpunkte er trifft.

| Szenen | bearbeitbar | Ablage |
| --- | --- | --- |
| in Aura angelegt | ja | `scene.0.aura.<name>` |
| im Admin des Szenen-Adapters angelegt | nein, nur auslösen (Schloss statt **⋯**), auch kein eigenes Icon | `scene.0.…` |

## Bedienung

| Aktion | |
| --- | --- |
| Tipp auf eine Szene | Szene einschalten, auch wenn sie schon aktiv ist |
| **⏻** | Szene ausschalten; nur bei Szenen, die ausgeschaltet werden können — im Szenen-Adapter „Wert bei FALSE“ |
| hervorgehoben | alle Geräte stehen auf den Werten der Szene |

Wer im Dashboard Szenen ändern darf, regelt `allowEdit` zusammen mit dem PIN von Bereich oder Tab.

## Einstellungen

| Option | Standard | |
| --- | --- | --- |
| `layout` | `default` | `default` = Liste, `card` = Kacheln |
| `allowEdit` | `false` | Szenen auch im Dashboard anlegen und bearbeiten |
| `showDeviceCount` | `true` | Anzahl Geräte je Szene (Liste) |
| `showForeignScenes` | `false` | Szenen aus dem Admin mit anzeigen |
| `sceneDps` | leer | Muster der im Dashboard wählbaren Datenpunkte |
| `autoHeight` | `false` | Höhe folgt der Zahl der Szenen — siehe [Höhe an Inhalt anpassen](../einstellungen/editor#hohe-an-inhalt-anpassen) |

## Hinweise im Widget

| Hinweis | Ursache |
| --- | --- |
| Szenen-Adapter nicht installiert | Adapter `scenes` fehlt |
| Szenen-Adapter läuft nicht | Instanz gestoppt, Auslösen wirkt nicht |
| keine weiteren Szenen (unter „Szenen verwalten“) | im Admin des Szenen-Adapters ist nichts angelegt; `showForeignScenes` zeigt dann nichts |
| Das Icon wurde nicht gespeichert | laufender Aura-Adapter ist älter als die Oberfläche; Adapter aktualisieren |
| Das Ausschalten wurde nicht gespeichert | wie beim Icon: Adapter aktualisieren |
| Ohne Wert (beim Auslösen „aus“) | Gerät hatte beim Speichern keinen Wert |
| Nicht als Szenen-Gerät nutzbar | Datenpunkt nicht in `sceneDps`, nur lesbar, `system.*` oder `scene.*` |
| nicht verfügbar (im Popup) | Datenpunkt existiert nicht mehr; Gerät entfernen |
