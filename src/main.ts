import "@fontsource-variable/archivo/wdth.css";
import "./style.css";
import { DEMO_LIBRARY, searchTracks } from "./library";
import { DemoPlayer, type Player } from "./player";
import { SEARCH, Stage, type View } from "./stage";
import { THEMES, type ThemeName } from "./theme";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("raum");
const search = $<HTMLInputElement>("suche");
const position = $<HTMLInputElement>("position");
const tag = $("schild");

const player: Player = new DemoPlayer();
const library = DEMO_LIBRARY;
const IDLE_MS = 45_000;

/** Kleine Einstellungen merken. Klappt das Speichern nicht, läuft alles trotzdem. */
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* egal */ } },
};

async function start() {
  // Schrift zuerst laden, denn sie wird auf Hüllen und Schilder gemalt.
  await Promise.all(["450 18px", "700 20px"].map((f) => document.fonts.load(`${f} "Archivo Variable"`))).catch(() => {});

  const stage = new Stage(canvas);
  stage.setLibrary(library);
  stage.progress = () => player.position() / (player.state.track?.duration || 1);

  // ---- Stil ----
  const names = Object.keys(THEMES) as ThemeName[];
  let theme: ThemeName = names.find((n) => n === store.get("stil")) ?? "holz";
  const applyTheme = () => {
    stage.setTheme(theme);
    document.documentElement.dataset.stil = theme;
    $("stil").textContent = `Stil: ${THEMES[theme].label}`;
  };
  applyTheme();
  $("stil").onclick = () => {
    theme = names[(names.indexOf(theme) + 1) % names.length];
    store.set("stil", theme);
    applyTheme();
  };

  // ---- Ansicht ----
  const setView = (view: View) => {
    stage.view = view;
    $("ansicht").textContent = view === "regal" ? "Zum Plattenspieler" : "Zurück zum Regal";
  };
  $("ansicht").onclick = () => setView(stage.view === "regal" ? "spieler" : "regal");
  let lastInput = performance.now();
  for (const e of ["pointermove", "pointerdown", "keydown", "wheel"]) addEventListener(e, () => (lastInput = performance.now()), { passive: true });

  // ---- Platte auflegen ----
  const playFocused = () => {
    const shelf = stage.active;
    if (!shelf?.tracks.length) return;
    const index = Math.round(shelf.target);
    if (shelf.tracks[index].id !== player.state.track?.id) player.play(shelf.tracks, index, shelf.id);
    setView("spieler");
  };

  // ---- Maus, Rad, Finger ----
  const toUnit = (e: PointerEvent): [number, number] => [(e.clientX / canvas.clientWidth) * 2 - 1, 1 - (e.clientY / canvas.clientHeight) * 2];
  // Nach dem Feinstellen mit dem Rad zählt erst wieder eine deutliche Mausbewegung.
  let wheelAt: [number, number] | null = null;
  let press: [number, number] | null = null;
  // Wechselt die Reihe, fährt das Regal unter dem Zeiger weiter. Damit es dann nicht
  // von selbst weiterspringt, braucht der nächste Wechsel eine echte Bewegung.
  let rowSince: number | null = null;
  const hover = (e: PointerEvent) => {
    if (stage.view !== "regal") return;
    if (wheelAt && Math.hypot(e.clientX - wheelAt[0], e.clientY - wheelAt[1]) < 14) return;
    wheelAt = null;
    const keep = rowSince !== null && Math.abs(e.clientY - rowSince) < 45;
    const hit = stage.pick(...toUnit(e), keep);
    if (!keep) rowSince = hit && hit !== "spieler" && hit.shelf.id !== stage.activeId ? e.clientY : null;
    canvas.classList.toggle("greifbar", !!hit);
    if (hit && hit !== "spieler") stage.focus(hit.shelf, hit.index);
  };
  canvas.addEventListener("pointermove", hover);
  canvas.addEventListener("pointerdown", (e) => {
    press = [e.clientX, e.clientY];
    canvas.focus();
    hover(e);
  });
  canvas.addEventListener("pointerup", (e) => {
    const start = press;
    press = null;
    if (!start || stage.view !== "regal") return;
    // Mit dem Finger wischen heißt gleiten, erst ein Tippen legt auf.
    if (Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 10) return;
    const keep = rowSince !== null && Math.abs(e.clientY - rowSince) < 45;
    const hit = stage.pick(...toUnit(e), keep);
    if (hit === "spieler") setView("spieler");
    else if (hit) playFocused();
  });
  let wheelSum = 0;
  let lastPos: [number, number] = [0, 0];
  canvas.addEventListener("pointermove", (e) => (lastPos = [e.clientX, e.clientY]));
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (stage.view === "spieler") return setView("regal");
    const px = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode === 1 ? 33 : 1);
    wheelSum += px / 100;
    const step = Math.trunc(wheelSum);
    wheelSum -= step;
    if (step && stage.active) stage.focus(stage.active, Math.round(stage.active.target) + step);
    wheelAt = lastPos;
  }, { passive: false });

  // ---- Tastatur ----
  addEventListener("keydown", (e) => {
    const typing = e.target === search;
    if (e.key === "Escape") {
      if (search.value) {
        search.value = "";
        stage.setSearch(null);
      } else setView("regal");
      canvas.focus();
      return;
    }
    if (typing) {
      if (e.key === "Enter") playFocused(), canvas.focus();
      if (e.key === "ArrowDown") canvas.focus(), e.preventDefault();
      return;
    }
    if (e.key === "/" || (e.ctrlKey && e.key.toLowerCase() === "f")) {
      e.preventDefault();
      search.select();
    } else if (e.key === "F11") {
      e.preventDefault();
      void toggleFullscreen();
    } else if (e.target === canvas || e.target === document.body) {
      const shelf = stage.active;
      const go = (n: number) => { setView("regal"); if (shelf) stage.focus(shelf, Math.round(shelf.target) + n); };
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "ArrowDown") setView("regal"), stage.moveRow(1);
      else if (e.key === "ArrowUp") setView("regal"), stage.moveRow(-1);
      else if (e.key === "Enter") playFocused();
      else if (e.key === " ") player.toggle();
      else return;
      e.preventDefault();
    }
  });

  // ---- Suche ----
  search.addEventListener("input", () => {
    const text = search.value.trim();
    stage.setSearch(text ? searchTracks(library, text) : null);
    if (text) setView("regal");
  });

  // ---- Leiste ----
  const PLAY = "M7 4v16l13-8z", PAUSE = "M7 5h4v14H7zM13 5h4v14h-4z";
  $("play").onclick = () => player.toggle();
  $("weiter").onclick = () => player.next();
  $("zurueck").onclick = () => player.previous();
  $("shuffle").onclick = () => player.setShuffle(!player.state.shuffle);
  let dragging = false;
  position.addEventListener("input", () => (dragging = true));
  position.addEventListener("change", () => {
    dragging = false;
    player.seek((+position.value / 1000) * (player.state.track?.duration ?? 0));
  });
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const tick = () => {
    const { track } = player.state;
    if (!track) return;
    const now = dragging ? (+position.value / 1000) * track.duration : player.position();
    if (!dragging) position.value = String((now / track.duration) * 1000);
    $("zeit").textContent = clock(now);
    $("dauer").textContent = clock(track.duration);
  };
  setInterval(tick, 500);

  player.onChange((s) => {
    stage.playing = s.playing;
    $("leiste").hidden = !s.track;
    $("hinweis").hidden = !!s.track;
    if (s.track) {
      stage.putOn(s.track, s.shelfId);
      $("titel").children[0].textContent = s.track.title;
      $("titel").children[1].textContent = s.track.artist;
      document.title = `${s.track.title} – ${s.track.artist}`;
    }
    $("play").setAttribute("aria-label", s.playing ? "Pause" : "Abspielen");
    $("play").querySelector("path")!.setAttribute("d", s.playing ? PAUSE : PLAY);
    $("shuffle").setAttribute("aria-pressed", String(s.shuffle));
    tick();
  });

  // ---- Schild an der Platte ----
  let shown = "";
  const updateTag = () => {
    const t = stage.tag();
    const empty = stage.activeId === SEARCH && !stage.active?.tracks.length;
    tag.classList.toggle("da", !!t || empty);
    if (empty) {
      if (shown !== "leer") {
        tag.children[0].textContent = "Nichts gefunden";
        tag.children[1].textContent = "Versuch es mit einem anderen Wort.";
        shown = "leer";
      }
      tag.style.transform = "translate(20px, 76px)";
    } else if (t) {
      if (shown !== t.track.id) {
        tag.children[0].textContent = t.track.title;
        tag.children[1].textContent = t.track.artist;
        shown = t.track.id;
      }
      const w = tag.offsetWidth;
      const x = Math.max(12, Math.min(innerWidth - w - 12, t.x - w / 2));
      tag.style.transform = `translate(${x.toFixed(1)}px, ${t.y.toFixed(1)}px)`;
    }
  };

  // ---- Bildschleife: zeichnet nur, wenn sich etwas ändert ----
  let last = performance.now();
  let drawn = 0;
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    if (stage.view === "regal" && player.state.playing && !search.value && now - lastInput > IDLE_MS) setView("spieler");
    // Ohne Bewegung mit höchstens 30 Bildern, das schont den Rechner im Dauerbetrieb.
    if (calm && now - last < 30) return;
    const state = stage.step(Math.max(0, Math.min(0.05, (now - last) / 1000)));
    last = now;
    calm = state !== "bewegt" && now - lastInput > 300;
    if (state === "ruhe") return;
    stage.render();
    updateTag();
    drawn++;
  };
  let calm = false;
  requestAnimationFrame(frame);

  if (import.meta.env.DEV) Object.assign(window, { regal: { stage, player, updateTag, drawn: () => drawn } });
}

async function toggleFullscreen() {
  if ("__TAURI_INTERNALS__" in window) {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const w = getCurrentWindow();
    await w.setFullscreen(!(await w.isFullscreen()));
  } else if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen().catch(() => {});
}

void start();
