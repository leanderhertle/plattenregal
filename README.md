# Plattenregal

Spotify als 3D-Raum: Jede Playlist ist ein Regalbrett, jeder Song eine Platte. Gedacht für den zweiten Bildschirm, neben der normalen Spotify-App.

**Stand:** Prototyp mit erfundenen Beispielsongs. Es gibt noch keine Spotify-Verbindung und keinen Ton.

## Bedienung

| Eingabe | Wirkung |
| --- | --- |
| Maus über eine Reihe | durch die Platten gleiten |
| Mausrad, ← → | eine Platte weiter |
| ↑ ↓ | Reihe wechseln |
| Klick, Enter | Platte auflegen |
| Leertaste | Pause |
| `/` oder Strg+F | Suche |
| Esc | Suche leeren, zurück zum Regal |
| F11 | Vollbild |

Läuft Musik und du machst 45 Sekunden nichts, fährt die Kamera von selbst zum Plattenspieler.

## Starten

```sh
npm install
npm run dev          # nur die Oberfläche, http://localhost:1420
npm run tauri dev    # als App (braucht Rust und unter Windows die C++ Build Tools)
```

Ohne Rust auf dem eigenen Rechner: Auf GitHub unter **Actions → Windows-App bauen → Run workflow** entsteht ein Installer zum Herunterladen.

## Aufbau

| Datei | Aufgabe |
| --- | --- |
| `src/player.ts` | Schnittstelle zur Musikquelle, dazu ein Demo-Player |
| `src/library.ts` | Playlists, Beispieldaten, Suche |
| `src/stage.ts` | Raum, Kamera, Licht |
| `src/shelf.ts` | Regalbrett und das Gleiten |
| `src/turntable.ts` | Plattenspieler, Tonarm, Flug der Platte |
| `src/theme.ts` | Stile „Holz“ und „Modern“ |
| `src-tauri/` | Windows-App in Rust, merkt sich Fenster und Bildschirm |

Der Raum reagiert nur auf Meldungen des Players. Eine Spotify-Anbindung ersetzt `DemoPlayer`. Songs, die in der normalen Spotify-App gestartet werden, legt der Plattenspieler dann genauso auf.
