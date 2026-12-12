# Pre-visit prefill: API and data source list (Bavaria)

Stand 11 Dec 2026. Alles aus Dokumentation und Dienstbeschreibungen gelesen, **kein Dienst live getestet**. Item-IDs stehen in der Ownership-Tabelle im Output-Doc (https://claude.ai/artifact/DYbBmjoomyTpg7V4XbgeWH).

## Regeln für alle Quellen

- Jeder Treffer wird ein `ItemAnswer` mit `evidence.type = maps` oder `derived`, `stage = pre_visit`.
- Kein Treffer, Fehler oder Timeout: Status `missing`, nie raten.
- Amtlich unsichere oder nur grobe Daten: Status `needs_human`, Confidence `low`.
- Gemessener Wert vor Ort schlägt jeden Pre-Fill-Wert. Widerspruch bleibt `conflict`.
- Adresse zuerst geocoden, dann alle Quellen parallel mit Timeout aufrufen.

## A. Google (Key nötig)

| Quelle | Endpoint | Felder | Füllt Item | Confidence | Hinweis |
|---|---|---|---|---|---|
| Geocoding API | `maps.googleapis.com/maps/api/geocode/json` | lat/lng, Adresse, PLZ, Gemeinde | Basis für alle anderen | hoch | Adresse normalisieren |
| Solar API buildingInsights | `solar.googleapis.com/v1/buildingInsights:findClosest` | Dachsegmente (Neigung, Azimut, Fläche), maxArrayPanels, Einstrahlung, evtl. vorhandene PV | Dachneigung (`faf31360`), Dachflächen, Ausrichtung, bestehende PV (nur Hinweis) | mittel bis hoch | Daten max. 30 Tage cachen. Abdeckung pro Adresse testen |
| Solar API dataLayers | `solar.googleapis.com/v1/dataLayers:get` | RGB-Luftbild, DSM | Bild für Vision-Modell | mittel | Satellit statt Static Maps (EEA-Falle) |
| Street View Static + Metadata | `maps.googleapis.com/maps/api/streetview` und `/streetview/metadata` | Fassadenbild, Aufnahmedatum | Vision-Hinweise: Ziegelart, Außenwand, PV/Solarthermie, Denkmal-Indiz | niedrig | Immer `needs_human`. Nutzungsbedingungen für automatische Auswertung vorher prüfen |

## B. Bayern Open Data (LDBV, CC BY 4.0)

| Quelle | Zugang | Felder | Füllt Item | Confidence | Hinweis |
|---|---|---|---|---|---|
| LoD2-BY | Download CityGML/Shape, vorab in eine Tabelle laden | Gebäudefunktion, Geschosse (nicht überall), Dachform (13 Typen), Gebäudehöhe, Traufhöhe | Gebäudetyp, Dachform, Geschosse, Höhe; Gegencheck zur Solar API | mittel | Kein WFS. Höhe meist 20 bis 30 cm genau |
| Hausumringe HU-BY | Download Shape, wöchentlich | Grundriss | Grundfläche, Abstand zum Nachbarn | hoch | Katastergenau |
| DOP20 | WMS `geoservices.bayern.de/od/wms/dop/v1/dop20?` | Luftbild RGB/CIR | Vision: Ziegelart, Solarthermie, Eternit-Verdacht | niedrig | Auch als Fallback für Satellit |
| ALKIS Parzellarkarte | WMS `geoservices.bayern.de/od/wms/alkis/v1/parzellarkarte?` | Flurstücksgrenzen | Grundstücksskizze, Abstand | mittel | CC BY-ND. Keine Eigentümerdaten |
| Denkmal (BLfD) | WMS `geoservices.bayern.de/od/wms/gdi/v1/denkmal`, GetFeatureInfo | Denkmal ja/nein, Art | Denkmalschutz (`e38f2040`) | mittel | CC BY-ND. Nicht amtlich, immer `needs_human` mit Hinweis. Kein Treffer: `missing`. Deep Link `geoportal.bayern.de/bayernatlas/denkmal?location=PLZ;Straße;Nr&marker=true` für den Berater |

## C. Energie-Atlas Bayern (LfU, CC BY 4.0)

| Quelle | Endpoint | Felder | Füllt Item | Confidence | Hinweis |
|---|---|---|---|---|---|
| Planungsgrundlagen Wärme | WMS `lfu.bayern.de/gdi/wms/energieatlas/planungsgrundlagen_waerme?` | Feuerstätten Medianbaujahr und Nennleistung pro Baublock, Wärmebedarf, Wärmenetze | Prior für Heizungsart und Alter, Fernwärme-Hinweis | niedrig | Nur Blockebene |
| Photovoltaikanlagen | WMS `lfu.bayern.de/gdi/wms/energieatlas/photovoltaikanlagen?` | EEG-Anlagen, kWp, Inbetriebnahme | Gegencheck bestehende PV | sehr niedrig | Anlagen bis 30 kW liegen in der Gemeindemitte, nicht am Haus |
| Solaratlas | WMS `bayern.giscad.cloud/wms/energieatlas/solaratlas` | Globalstrahlung, Sonnenstunden | Ertragsplausibilität | mittel | Ergänzt PVGIS |

## D. Bund und weitere

| Quelle | Zugang | Felder | Füllt Item | Confidence | Hinweis |
|---|---|---|---|---|---|
| Zensus 2022 Gitter | CSV 100 m Zellen (Destatis) | Gebäude nach Baujahr, Typ, Heizungsart, Energieträger | Priors für Baujahr, Heizungsart, Energieträger | niedrig | Zellwert, nicht das Haus. Cell-Key-Rauschen. Quelle angeben |
| Netzbetreiber | `the78mole/vnbdigitaler` (JSON, PLZ zu Netzbetreiber), Fallback Marktstammdatenregister | Verteilnetzbetreiber | Netzbetreiber-Items in beiden Grid-Blöcken (Fakt einmal, auf beide IDs mappen) | mittel | Bei mehreren Treffern `needs_human`. Nur Niederspannung, ohne Gewähr |
| PVGIS 5.3 | `re.jrc.ec.europa.eu/api/v5_3/` | Jahresertrag je Neigung und Azimut | Ertrag, Plausibilitätscheck | hoch | Nur Backend, kein Key |
| Förderung | eigene Regeltabelle | EEG, KfW 458, Münchner FKG | Info für Dossier | n/a | Stand Dez 2026, FKG 27 erwartet am 4. Jan 2027 |
| Optional Mapillary | Graph API | Straßenbilder, offen lizenziert | Alternative zu Street View | niedrig | Lückenhafte Abdeckung |

## E. Kein Online-Zugang (bleibt Kunde oder Besuch)

Zählernummer und -stand, Hauptsicherung, Heizung vor Ort, alle Fotos, Unterschriften, Kundenwünsche, Eigentümer, Grundbuch, Geburtsdatum und Vollmacht. Quelle: Kundenformular, hochgeladene Dokumente oder der Besuch.

## F. Reihenfolge für die Implementierung

1. Geocoding plus Solar API buildingInsights (Kern, Gate Sa 14:00).
1. LoD2 und Hausumringe in eine Tabelle laden und per Koordinate abfragen.
1. Netzbetreiber (vnbdigitaler) und PVGIS.
1. Denkmal-WMS GetFeatureInfo.
1. Zensus-Priors und Energie-Atlas Wärme.
1. DOP20 und Street View mit Vision-Modell (Bonus).
1. Cache für die 3 Demo-Adressen, damit die Demo ohne Netz läuft.

## G. Offene Punkte

- Dienste live testen, bevor sie in die Demo kommen.
- Street-View-Nutzungsbedingungen prüfen.
- Denkmal-Lizenz CC BY-ND und Datenschutzhinweis der BLfD beachten.

## H. Pro Item: was vorab gefüllt werden kann

Legende: **Pre-Fill** = vor dem Besuch aus Adresse und APIs. **Form** = Kundenformular vor dem Besuch. **Besuch** = Transkript oder Foto vor Ort. Status bei Pre-Fill ist `filled` nur bei hoher Confidence, sonst `needs_human`. Alle Zeilen enden bei Fehlschlag in `missing`.

### PV-Block

| Item | ID | Pre-Fill aus | Wie | Rest kommt von |
|---|---|---|---|---|
| Desired system size in kWp | `6c27d96c` | Solar API, PVGIS | Vorschlag aus Dachfläche und Verbrauch (Form), nur Obergrenze | Besuch (Kundenwunsch), Form |
| Smart energy management | `b5e75f13` | nichts | n/a | Besuch, Form |
| When should the project be carried out | `9e6950c6` | nichts | n/a | Form, Besuch |
| Competing offer received | `b9ff8b42` | nichts | n/a | Form, Besuch |
| Other customer wishes | `3a610b58` | nichts | n/a | Form, Besuch |
| Is the building listed | `e38f2040` | Denkmal-WMS BLfD | GetFeatureInfo am Koordinatenpunkt, Street-View-Indiz optional | Berater bestätigt (`needs_human`) |
| Ownership | `f2e029d6` | nichts frei verfügbar | Grundbuch nicht öffentlich | Form, Besuch |
| Can scaffolding be put up | `bd6aa2b7` | Hausumringe, LoD2, Parzellenkarte | Abstand zu Nachbarn und Grenze als Hinweis | Foto vor Ort |
| Scaffolding area | `b3d365c5` | Street View, DOP20 | Bild nur als Orientierung | Foto vor Ort |
| More information about the building | `c492d8da` | LoD2, Zensus, Energie-Atlas | Gebäudefunktion, Geschosse, Höhe, Baujahr-Prior | Besuch |
| Photos of the roof surfaces | `1aa2942f` | Solar API Segmente, DOP20 | Liste der Dachflächen und Ausrichtung als Fotoplan | Fotos vor Ort |
| Roof pitch | `faf31360` | Solar API, LoD2 | Neigung pro Segment, Gegencheck beider | Foto, Besuch |
| Tile type | `d9a11fbf` | DOP20 und Street View mit Vision | Vorschlag, niedrige Confidence | Foto vor Ort |
| Photo of a roof tile | `8386b490` | nichts | n/a | Foto vor Ort |
| Photos of the meter cabinet | `9b1143a1` | nichts | n/a | Foto vor Ort |
| Meter cabinet replacement | `9e18fc3f` | Zensus-Baujahr als Prior | Alter Bestand erhöht Wahrscheinlichkeit | Foto, Regelwerk |
| Meter cabinet number | `adf45a2f` | nichts | n/a (Bedeutung unklar, Reonic fragen) | Besuch |

### Heat-pump-Block

| Item | ID | Pre-Fill aus | Wie | Rest kommt von |
|---|---|---|---|---|
| How is hot water supplied | `b4da743f` | Zensus Heizungsart, Energie-Atlas Feuerstätten | Prior (z.B. Gas oder Öl im Block) | Foto, Besuch |
| Is there a solar thermal system | `1de0a7b5` | DOP20, Solar API, Street View | Vision-Hinweis auf Kollektoren | Foto, Besuch |
| Photos of the solar thermal system | `4a8e978c` | nichts | n/a | Foto vor Ort |
| More information about the hot water | `aeea755f` | nichts | n/a | Besuch |
| Photos of the current heating system | `1c1070c9` | nichts | n/a | Foto vor Ort |
| Narrowest and lowest passage dimensions | `4de79312` | nichts | n/a | Besuch (gemessen) |
| Location of indoor unit | `7715652d` | nichts | n/a | Foto vor Ort |
| Wall penetration, inside | `409f7ad8` | nichts | n/a | Foto vor Ort |
| Anything else noticeable | `f2efc498` | nichts | n/a | Orchestrator, Besuch |
| Heat pump location outdoors | `aaa8f15f` | Street View, Hausumringe | Orientierungsbild und Abstand | Foto vor Ort |
| Wall penetration, outside | `5dd345d5` | Street View | Fassadenbild als Hinweis | Foto vor Ort |
| Distance to neighbouring buildings | `a2aa5384` | Hausumringe, LoD2 | Abstand als Meter, in Bucket einsortieren | Besuch (gemessen) schlägt Pre-Fill |
| More information about the outdoor area | `ba7ef50f` | Parzellenkarte, DOP20 | Grundstücksform als Hinweis | Besuch |

### Netzanmeldung PV und Wärmepumpe (Fakt einmal, auf beide IDs mappen)

| Item | IDs PV / HP | Pre-Fill aus | Wie | Rest kommt von |
|---|---|---|---|---|
| Customer's date of birth | `04111cdb` / `6e3005da` | Form | Kunde trägt es vorab ein | Besuch |
| Reduced grid fees § 14a EnWG | `5b22bc4f` / `493519fa` | nichts | n/a | Besuch |
| Connection to the control box | `f44ea8c2` / `562091a5` | nichts | n/a | Besuch, Elektriker |
| Existing PV system | `0c08e347` | Solar API (Modulerkennung), Energie-Atlas PV (schwach) | Hinweis, nie als Beleg | Besuch, Foto |
| Details of the existing system | `f730f804` | Energie-Atlas PV, MaStR | nur wenn >30 kW oder EEG, sonst leer | Form, Besuch |
| Meter number | `02312763` / `8d990f28` | nichts | n/a | Foto OCR, Form-Upload |
| Meter location | `28e68255` / `56a5c6e3` | nichts | n/a | Besuch |
| If meters are merged: both numbers | `4e92c68d` | nichts | n/a | Foto, Besuch |
| Property type | `95a7efc3` | LoD2 Gebäudefunktion, Hausumringe | Einfamilienhaus oder Mehrfamilienhaus, Reihenhaus hat keine Option | Besuch bestätigt |
| Meters need merging | `bbb6898c` | nichts | n/a | Foto, Besuch |
| Meter change needed | `c72e7218` | Zensus-Baujahr als Prior | schwach | Foto, Regelwerk |
| Apply for a meter | `3f99f655` | nichts | n/a | Besuch |
| Photo 1.8.0 | `2541a74d` / `8725cdfd` | nichts | n/a | Foto vor Ort |
| Photo 2.8.0 | `05b94107` | nichts | n/a | Foto vor Ort |
| Photo of service connection box | `2dd18f63` | nichts | n/a | Foto vor Ort |
| Power of attorney | `c53e0089` / `ddae4772` | Form-Upload | Kunde lädt es vorab hoch | Nachreichen |
| Photo quality check | `148134d0` / `025b3032` | nichts | n/a | aus allen Fotos abgeleitet |
| Netzbetreiber (falls ein Item danach fragt) | siehe Ownership-Tabelle | vnbdigitaler, MaStR | PLZ zu Verteilnetzbetreiber | Berater bestätigt bei Mehrdeutigkeit |

### Signaturen (immer leer)

`e0d8bd3b`, `b14c6c6c`, `68c09b71`, `b410e00a`, `44085697`, `11344ad3`, `a49dbd1c`. Kein Pre-Fill, Status `needs_human`.

### Zählung

Von 62 füllbaren Items haben **etwa 14 eine Pre-Fill-Quelle** (Dachneigung, Dachflächen und Fotoplan, Gebäudeinfo, Denkmal, Gebäudetyp, Nachbarabstand, Grüstenstück, Solarthermie-Hinweis, bestehende PV als Hinweis, Netzbetreiber, Systemgröße-Obergrenze, Ziegelart-Vorschlag, Heißwasser-Prior, Zählerschrank-Prior). Davon sind nur Dachneigung, Dachflächen, Gebäudefunktion und Netzbetreiber belastbar. Weitere 3 bis 4 kommen aus dem Kundenformular (Geburtsdatum, Vollmacht, Verbrauch, ggf. Zeitplan). **Gut 40 Items bleiben reiner Besuch**: Fotos, Messwerte, Signaturen und Kundenwünsche.
