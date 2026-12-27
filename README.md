# Plattenregal

Spotify als 3D-Raum: Jede Playlist ist ein Regalbrett, jeder Song eine Platte. Gedacht für den zweiten Bildschirm, neben der normalen Spotify-App.

**Stand:** Das Zimmer, die Spotify-Anmeldung und die Fernsteuerung sind gebaut. Ohne Anmeldung stehen Beispielplatten im Regal. Der Ton kommt immer aus der normalen Spotify-App, dafür braucht es Premium.

## Mit Spotify verbinden

1. Auf [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) eine App anlegen („Create app“).
2. Als Redirect URI `http://127.0.0.1:8898/callback` eintragen und „Web API“ auswählen.
3. In Plattenregal oben auf „Mit Spotify verbinden“ klicken und die Client ID einfügen. Das Client Secret wird nicht gebraucht.

Gespeichert wird nur ein Anmelde-Token, und zwar in der Windows-Anmeldeinformationsverwaltung.

## Bedienung

| Eingabe | Wirkung |
| --- | --- |
| Maus über eine Reihe | durch die Platten gleiten |
| Mausrad, ← → | eine Platte weiter |
| ↑ ↓ | Reihe wechseln |
| Bild ↑ ↓ | zum nächsten Regal |
| Klick, Enter | Platte auflegen |
| Klick auf den Plattenspieler, Leertaste | Pause |
| Mausrad über dem Verstärker | Lautstärke |
| R | blind eine Platte greifen |
| `/` oder Strg+F | Suche |
| Esc | Suche leeren, Ansicht zurück |
| F11 | Vollbild |

Läuft Musik und du machst 45 Sekunden nichts, fährt die Kamera von selbst zum Plattenspieler, und die Knöpfe blenden sich aus.

## Starten

```sh
npm install
npm run dev          # nur die Oberfläche, http://localhost:1420
npm run tauri dev    # als App (braucht Rust und unter Windows die C++ Build Tools)
```

## Einstellungen

Über den Knopf „Einstellungen“ oben rechts: Knistern an, aus und wie laut, Bildqualität, die Kamerafahrt zum Plattenspieler, Updates und die Verbindung zu Spotify.

## Installieren und Updates

Den Installer gibt es unter [Releases](https://github.com/leanderhertle/plattenregal/releases/latest). Danach braucht man ihn nicht mehr: Die App schaut beim Start und alle vier Stunden nach (in den Einstellungen abschaltbar), ob es eine neue Version gibt, und zeigt dann oben den Knopf „Update auf …“.

Neue Version herausbringen:

1. Version in `package.json`, `src-tauri/Cargo.toml` und `src-tauri/tauri.conf.json` erhöhen, in `NEUES.md` schreiben, was neu ist, und auf `main` pushen.
2. Auf GitHub [Actions → Release](https://github.com/leanderhertle/plattenregal/actions/workflows/release.yml) öffnen und „Run workflow“ klicken.

GitHub baut die App dann und legt den Release an. Dafür muss im Repo das Secret `TAURI_SIGNING_PRIVATE_KEY` gesetzt sein. Die App nimmt nur Updates an, die mit diesem Schlüssel signiert sind.

## Aufbau

| Datei | Aufgabe |
| --- | --- |
| `src/player.ts` | Schnittstelle zur Musikquelle, dazu ein Demo-Player |
| `src/spotify.ts` | Spotify: Playlists, Suche, Fernsteuerung |
| `src/stage.ts` | Kamera, Regale, Zusammenspiel |
| `src/room.ts`, `src/props.ts`, `src/furniture.ts` | Zimmer, Licht, Teppiche, Sofa, Lampen, Gitarre, Verstärker, Neon |
| `src/shelf.ts` | Regalbrett und das Gleiten |
| `src/turntable.ts` | Plattenspieler, Tonarm, Flug der Platte |
| `src/effects.ts` | Kantenschatten, Tiefenunschärfe, Schein, Kamera-Look, Qualitätsstufen |
| `werkzeug/` | Berechnet mit Blender das Licht, das Wände und Möbel weitergeben |
| `src/sound.ts` | Knistern und Nadel |
| `src-tauri/src/spotify.rs` | Anmeldung in Rust |
| `src/update.ts`, `src-tauri/src/update.rs` | Updates suchen und installieren |

Der Raum reagiert nur auf Meldungen des Players. Songs, die in der normalen Spotify-App starten, legt der Plattenspieler deshalb genauso auf.

Möbel und Foto-Texturen in `public/assets` stammen von [Poly Haven](https://polyhaven.com) (CC0). Teppiche, Sofa, Lampen, Bierflaschen, Gitarre, Verstärker und Neonschrift sind selbst gebaut. Die Dateien `licht_*.webp` enthalten vorberechnetes Licht. Wer Lampen oder große Möbel umstellt, sollte sie mit `werkzeug/licht.py` neu erzeugen.
