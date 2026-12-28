# Flaschengeist

Fenster fliegen beim Minimieren und Schließen in die Taskleiste und beim Öffnen wieder heraus, wie auf dem Mac.

## Aufbau
- `src/main.rs`: Start, Symbol neben der Uhr, Menü, Wächter-Prozess
- `src/geist.rs`: Ablauf. Hört auf Fenster-Ereignisse, startet und beendet Flüge
- `src/fenster.rs`: fremde Fenster erkennen, vermessen, kurz durchsichtig schalten und zurückstellen
- `src/aufnahme.rs`: Bild eines Fensters (Windows.Graphics.Capture)
- `src/grafik.rs`, `src/shader.hlsl`: Zeichnen des Flugs (Direct3D 11, DirectComposition)
- `src/ziel.rs`: findet das Symbol in der Leiste (Klickstelle, Bedienungshilfen, gemerkte Stelle, Mitte)
- `pruefstand/`: startet das Programm auf einem echten Windows, bedient Fenster und filmt den Bildschirm
- `testlauf.yml`: GitHub-Ablauf dazu, gehört nach `.github/workflows/`

## Bauen (Linux)
Braucht `mingw-w64`, `nsis` und das Rust-Ziel `x86_64-pc-windows-gnu`. Dann `./pruefen.sh`; Programm und Installer liegen in `bin/`.

## Fehlersuche
`FLASCHENGEIST_PROTOKOLL=datei.txt` schreibt mit, `FLASCHENGEIST_DEHNUNG=5` macht alles fünfmal langsamer.
