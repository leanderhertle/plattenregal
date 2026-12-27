import "@fontsource-variable/archivo/wdth.css";
import "./style.css";
import { DEMO_LIBRARY, searchTracks, type Playlist, type Track } from "./library";
import { DemoPlayer, type Player, type PlayerState } from "./player";
import { Crackle } from "./sound";
import { loadLibrary, searchSpotify, SpotifyApi, SpotifyPlayer } from "./spotify";
import { watchUpdates } from "./update";
import type { Quality } from "./effects";
import { SEARCH, Stage, type Hit, type View } from "./stage";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("raum");
const search = $<HTMLInputElement>("suche");
const position = $<HTMLInputElement>("position");
const volume = $<HTMLInputElement>("volumen");
const dialog = $<HTMLDialogElement>("verbinden");
const tag = $("schild");

const IDLE_MS = 45_000;
const REST_MS = 20_000;
const SLEEP_MINUTES = [0, 15, 30, 60];
const inApp = "__TAURI_INTERNALS__" in window;

/** Kleine Einstellungen merken. Klappt das Speichern nicht, läuft alles trotzdem. */
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* egal */ } },
  remove: (k: string) => { try { localStorage.removeItem(k); } catch { /* egal */ } },
};

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  try {
    return await invoke<T>(command, args);
  } catch (e) {
    throw e instanceof Error ? e : new Error(String(e)); // Rust meldet Fehler als Text
  }
}

let noticeTimer = 0;
function notice(text: string) {
  $("meldung").textContent = text;
  $("meldung").hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => ($("meldung").hidden = true), 7000);
}

async function start() {
  // Schrift zuerst laden, denn sie wird auf Hüllen und Schilder gemalt.
  await Promise.all(["450 18px", "700 20px"].map((f) => document.fonts.load(`${f} "Archivo Variable"`))).catch(() => {});

  const stage = new Stage(canvas);
  const crackle = new Crackle();
  let player: Player = new DemoPlayer();
  let library: Playlist[] = DEMO_LIBRARY;
  let api: SpotifyApi | null = null;
  stage.onError = (e) => notice(e.message);
  stage.progress = () => player.position() / (player.state.track?.duration || 1);
  stage.onQuality = (q) => notice(`Der Rechner kommt nicht ganz mit. Bildqualität steht jetzt auf „${q}“.`);

  // ---- Ansicht ----
  const NEXT: Record<View, View> = { zimmer: "regal", regal: "spieler", spieler: "zimmer" };
  const NAME: Record<View, string> = { zimmer: "Ganzes Zimmer", regal: "Zum Regal", spieler: "Zum Plattenspieler" };
  const setView = (view: View) => {
    stage.view = view;
    $("ansicht").textContent = NAME[NEXT[view]];
  };
  $("ansicht").onclick = () => setView(NEXT[stage.view]);
  setView("zimmer");
  let autoTurntable = true;
  let lastInput = performance.now();
  const awake = () => {
    lastInput = performance.now();
    document.body.classList.remove("ruhig");
  };
  for (const e of ["pointermove", "pointerdown", "keydown", "wheel"]) addEventListener(e, awake, { passive: true });

  // ---- Platte auflegen ----
  const playFocused = () => {
    const shelf = stage.active;
    if (!shelf?.tracks.length) return;
    const index = Math.round(shelf.target);
    if (shelf.tracks[index].id !== player.state.track?.id) player.play(shelf.list, index);
    setView("spieler");
  };
  /** Blind ins Regal greifen. Nimmt nur Bretter, deren Songs schon geladen sind. */
  const surprise = () => {
    const full = stage.rows.filter((s) => s.tracks.length && s.id !== SEARCH);
    const shelf = full[Math.floor(Math.random() * full.length)];
    if (!shelf) return;
    setView("regal");
    stage.focus(shelf, Math.floor(Math.random() * shelf.tracks.length));
    setTimeout(playFocused, 1500);
  };
  $("zufall").onclick = surprise;

  // ---- Maus, Rad, Finger ----
  const toUnit = (e: PointerEvent): [number, number] => [(e.clientX / canvas.clientWidth) * 2 - 1, 1 - (e.clientY / canvas.clientHeight) * 2];
  // Nach dem Feinstellen mit dem Rad zählt erst wieder eine deutliche Mausbewegung.
  let wheelAt: [number, number] | null = null;
  let press: [number, number] | null = null;
  let over: Hit = null;
  // Wechselt die Reihe, fährt das Regal unter dem Zeiger weiter. Damit es dann nicht
  // von selbst weiterspringt, braucht der nächste Wechsel eine echte Bewegung.
  let rowSince: [number, number] | null = null;
  const pick = (e: PointerEvent) => {
    const keep = !!rowSince && Math.hypot((e.clientX - rowSince[0]) / 2.5, e.clientY - rowSince[1]) < 45;
    const hit = stage.pick(...toUnit(e), keep);
    if (!keep) rowSince = hit && typeof hit === "object" && hit.shelf.id !== stage.activeId ? [e.clientX, e.clientY] : null;
    return hit;
  };
  const hover = (e: PointerEvent) => {
    if (stage.view !== "regal") {
      over = stage.pick(...toUnit(e));
    } else {
      if (wheelAt && Math.hypot(e.clientX - wheelAt[0], e.clientY - wheelAt[1]) < 14) return;
      wheelAt = null;
      over = pick(e);
      if (over && typeof over === "object") stage.focus(over.shelf, over.index);
    }
    canvas.classList.toggle("greifbar", !!over && (over !== "lautstaerke" || stage.view === "spieler"));
  };
  let lastPos: [number, number] = [0, 0];
  canvas.addEventListener("pointermove", (e) => {
    lastPos = [e.clientX, e.clientY];
    hover(e);
  });
  canvas.addEventListener("pointerdown", (e) => {
    press = [e.clientX, e.clientY];
    canvas.focus();
    hover(e);
  });
  canvas.addEventListener("pointerup", (e) => {
    const start = press;
    press = null;
    // Mit dem Finger wischen heißt gleiten, erst ein Tippen legt auf.
    if (!start || Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 10) return;
    if (stage.view === "zimmer") {
      const hit = stage.pick(...toUnit(e));
      if (hit && typeof hit === "object") stage.focus(hit.shelf, hit.index);
      setView(hit === "spieler" || hit === "lautstaerke" ? "spieler" : "regal");
    } else if (stage.view === "regal") {
      if (over === "spieler" || over === "lautstaerke") setView("spieler");
      else if (over) playFocused();
    } else if (over === "spieler") player.toggle();
  });
  let wheelSum = 0;
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const px = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode === 1 ? 33 : 1);
    if (stage.view === "spieler" && over === "lautstaerke") {
      player.setVolume(Math.max(0, Math.min(1, player.state.volume - px / 2000)));
      return;
    }
    if (stage.view !== "regal") return setView("regal");
    wheelSum += px / 100;
    const step = Math.trunc(wheelSum);
    wheelSum -= step;
    if (step && stage.active) stage.focus(stage.active, Math.round(stage.active.target) + step);
    wheelAt = lastPos;
  }, { passive: false });

  // ---- Tastatur ----
  addEventListener("keydown", (e) => {
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "Escape") {
      if (search.value) {
        search.value = "";
        stage.setSearch(null);
      } else setView(stage.view === "regal" ? "zimmer" : "regal");
      canvas.focus();
      return;
    }
    if (e.target === search) {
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
      else if (e.key === "PageDown") setView("regal"), stage.moveRow(0, 1);
      else if (e.key === "PageUp") setView("regal"), stage.moveRow(0, -1);
      else if (e.key === "Enter") playFocused();
      else if (e.key === " ") player.toggle();
      else if (e.key.toLowerCase() === "r" && !e.ctrlKey) surprise();
      else return;
      e.preventDefault();
    }
  });

  // ---- Suche ----
  let searchRun = 0;
  search.addEventListener("input", async () => {
    const text = search.value.trim();
    const run = ++searchRun;
    if (!text) return stage.setSearch(null);
    setView("regal");
    if (!api) return stage.setSearch(searchTracks(library, text));
    await new Promise((ok) => setTimeout(ok, 350)); // nicht bei jedem Buchstaben fragen
    if (run !== searchRun) return;
    try {
      const found = await searchSpotify(api, text);
      if (run === searchRun) stage.setSearch(found);
    } catch (e) {
      notice((e as Error).message);
    }
  });

  // ---- Leiste ----
  const PLAY = "M7 4v16l13-8z", PAUSE = "M7 5h4v14H7zM13 5h4v14h-4z";
  $("play").onclick = () => player.toggle();
  $("weiter").onclick = () => player.next();
  $("zurueck").onclick = () => player.previous();
  $("herz").onclick = () => player.toggleLike();
  $("shuffle").onclick = () => player.setShuffle(!player.state.shuffle);
  volume.addEventListener("input", () => player.setVolume(+volume.value / 100));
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
    if (!dragging) position.value = String((now / (track.duration || 1)) * 1000);
    $("zeit").textContent = clock(now);
    $("dauer").textContent = clock(track.duration);
  };
  setInterval(tick, 500);

  let needle = false;
  const updateCrackle = () => crackle.run(needle && player.state.playing, player.state.volume);
  stage.onNeedle = (down) => {
    if (down && !needle) crackle.drop();
    needle = down;
    updateCrackle();
  };
  const show = (s: PlayerState) => {
    stage.playing = s.playing;
    stage.volume = s.volume;
    $("leiste").hidden = !s.track;
    if (s.track) {
      stage.putOn(s.track, s.shelfId);
      $("titel").children[0].textContent = s.track.title;
      $("titel").children[1].textContent = s.device ? `${s.track.artist} · ${s.device}` : s.track.artist;
      document.title = `${s.track.title} – ${s.track.artist}`;
    }
    $("play").setAttribute("aria-label", s.playing ? "Pause" : "Abspielen");
    $("play").querySelector("path")!.setAttribute("d", s.playing ? PAUSE : PLAY);
    $("shuffle").setAttribute("aria-pressed", String(s.shuffle));
    $("herz").setAttribute("aria-pressed", String(s.liked));
    if (document.activeElement !== volume) volume.value = String(Math.round(s.volume * 100));
    updateCrackle();
    tick();
  };

  // ---- Schlummern: nach der Zeit wird es dunkel und die Musik hält an ----
  let sleepIndex = 0, sleepTimer = 0;
  $("schlummern").onclick = () => {
    sleepIndex = (sleepIndex + 1) % SLEEP_MINUTES.length;
    const minutes = SLEEP_MINUTES[sleepIndex];
    clearTimeout(sleepTimer);
    stage.setDim(false);
    $("schlummern").textContent = minutes ? `Licht aus in ${minutes} min` : "Schlummern";
    $("schlummern").setAttribute("aria-pressed", String(!!minutes));
    if (!minutes) return;
    sleepTimer = window.setTimeout(() => {
      stage.setDim(true);
      if (player.state.playing) player.toggle();
      sleepIndex = 0;
      $("schlummern").textContent = "Schlummern";
      $("schlummern").setAttribute("aria-pressed", "false");
      addEventListener("pointerdown", () => stage.setDim(false), { once: true });
    }, minutes * 60_000);
  };

  // ---- Spotify ----
  const use = (p: Player, shelves: Playlist[]) => {
    (player as Partial<SpotifyPlayer>).stop?.();
    player = p;
    library = shelves;
    stage.setLibrary(shelves);
    p.onChange((s) => p === player && show(s));
    show(p.state);
  };
  const connected = async (clientId: string, first?: { token: string; expires_in: number }) => {
    let given = first;
    const next = new SpotifyApi(async () => {
      const t = given ?? (await invoke<{ token: string; expires_in: number }>("spotify_token", { clientId }));
      given = undefined;
      return t;
    });
    const shelves = await loadLibrary(next);
    api = next;
    const p = new SpotifyPlayer(next, () => invoke("spotify_open_app"), notice);
    p.library = shelves;
    use(p, shelves);
    $("spotify").hidden = true; // steht jetzt in den Einstellungen
    // An der Wand hängt, was du wirklich magst.
    const wall = async (id: string) => {
      const found: Track[] = [];
      await next.call("GET", id === "alben" ? "/me/albums?limit=20" : "/me/tracks?limit=50").then((page) => {
        for (const x of page?.items ?? []) {
          const a = x.album ?? x.track?.album;
          const large = a?.images?.[0]?.url;
          if (large) found.push({ id: a.id, title: a.name, artist: "", duration: 0, albumId: a.id, cover: large, coverLarge: large });
        }
      });
      return found;
    };
    const covers = [...(await wall("alben")), ...(await wall("lieblinge"))];
    if (covers.length) stage.setPosters(covers);
  };

  const idField = $<HTMLInputElement>("clientid");
  const say = (text: string) => ($("verbindenstatus").textContent = text);
  $("spotify").onclick = () => {
    $("nurapp").hidden = inApp;
    $("schritte").hidden = !inApp;
    $("abmelden").hidden = !api;
    idField.value = store.get("clientid") ?? "";
    say("");
    dialog.showModal();
  };
  $("schliessen").onclick = () => dialog.close();
  $("abmelden").onclick = async () => {
    await invoke("spotify_logout", { clientId: store.get("clientid") }).catch((e) => notice(e.message));
    store.remove("clientid");
    location.reload();
  };
  $("verbindenform").addEventListener("submit", async (e) => {
    e.preventDefault();
    const clientId = idField.value.trim();
    const button = $<HTMLButtonElement>("anmelden");
    button.disabled = true;
    say("Dein Browser öffnet sich. Bestätige dort die Anmeldung.");
    try {
      const token = await invoke<{ token: string; expires_in: number }>("spotify_login", { clientId });
      store.set("clientid", clientId);
      say("Deine Platten werden einsortiert …");
      await connected(clientId, token);
      dialog.close();
      setView("regal");
    } catch (err) {
      say((err as Error).message);
    } finally {
      button.disabled = false;
    }
  });

  use(player, library);
  stage.setPosters(library.flatMap((p) => p.tracks.slice(3, 5)));
  const savedId = store.get("clientid");
  if (inApp && savedId) {
    connected(savedId).catch((e) => notice(e.message === "abgemeldet" ? "Spotify hat dich abgemeldet. Klick oben auf „Mit Spotify verbinden“." : e.message));
  }

  // ---- Einstellungen ----
  const settings = $<HTMLDialogElement>("einstellfenster");
  const toggle = (id: string, initial: boolean, apply: (on: boolean) => void) => {
    const box = $<HTMLInputElement>(id);
    const saved = store.get(id);
    box.checked = saved ? saved !== "aus" : initial;
    apply(box.checked);
    box.addEventListener("change", () => {
      store.set(id, box.checked ? "an" : "aus");
      apply(box.checked);
    });
  };
  toggle("knistern", true, (on) => {
    crackle.enabled = on;
    $("knisternlautzeile").hidden = !on;
    updateCrackle();
  });
  toggle("fahrt", true, (on) => (autoTurntable = on));

  const loud = $<HTMLInputElement>("knisternlaut");
  loud.value = store.get("knisternlaut") ?? "100";
  const applyLoud = () => {
    crackle.loudness = +loud.value / 100;
    updateCrackle();
  };
  applyLoud();
  loud.addEventListener("input", () => (store.set("knisternlaut", loud.value), applyLoud()));

  const quality = $<HTMLSelectElement>("qualitaet");
  quality.value = store.get("qualitaet") ?? "auto";
  if (!quality.value) quality.value = "auto";
  const applyQuality = () => {
    stage.autoQuality = quality.value === "auto";
    stage.setQuality(stage.autoQuality ? "hoch" : (quality.value as Quality));
  };
  if (quality.value !== "auto") applyQuality();
  quality.addEventListener("change", () => (store.set("qualitaet", quality.value), applyQuality()));

  $("updatebereich").hidden = !inApp;
  if (inApp) {
    const updates = watchUpdates(invoke);
    toggle("updateauto", true, updates.auto);
    void import("@tauri-apps/api/app").then(async (m) => ($("version").textContent = `Version ${await m.getVersion()}`)).catch(() => {});
    const button = $<HTMLButtonElement>("updatesuchen");
    button.onclick = async () => {
      button.disabled = true;
      $("suchstatus").textContent = "Suche läuft …";
      const result = await updates.check();
      button.disabled = false;
      $("suchstatus").textContent = { neu: "", aktuell: "Du hast die neueste Version.", fehler: "GitHub ist gerade nicht erreichbar. Versuch es später noch einmal." }[result];
      if (result !== "neu" || !settings.open) return;
      settings.close();
      updates.open();
    };
  }
  $("einstellungen").onclick = () => {
    $("suchstatus").textContent = "";
    $("spotifystand").textContent = api ? "Spotify ist verbunden" : "Spotify ist nicht verbunden";
    $("spotifyknopf").textContent = api ? "Verwalten" : "Verbinden";
    settings.showModal();
  };
  $("spotifyknopf").onclick = () => {
    settings.close();
    $("spotify").click();
  };

  // ---- Schild an der Platte ----
  let shown = "";
  const updateTag = () => {
    const t = stage.tag();
    const shelf = stage.active;
    const empty = stage.view === "regal" && !!shelf && !shelf.tracks.length;
    tag.classList.toggle("da", !!t || empty);
    if (empty) {
      const text = shelf.loading ? "Wird einsortiert …" : shelf.id === SEARCH ? "Nichts gefunden" : "Hier steht nichts";
      if (shown !== text) {
        tag.children[0].textContent = text;
        tag.children[1].textContent = shelf.id === SEARCH ? "Versuch es mit einem anderen Wort." : shelf.list.name;
        shown = text;
      }
      tag.style.transform = "translate(20px, 76px)";
    } else if (t) {
      if (shown !== t.track.id) {
        tag.children[0].textContent = t.track.title;
        tag.children[1].textContent = t.track.isAlbum ? `Album von ${t.track.artist}` : t.track.artist;
        shown = t.track.id;
      }
      const w = tag.offsetWidth;
      const x = Math.max(12, Math.min(innerWidth - w - 12, t.x - w / 2));
      tag.style.transform = `translate(${x.toFixed(1)}px, ${t.y.toFixed(1)}px)`;
    }
  };

  // ---- Bildschleife ----
  let last = performance.now();
  let lively = true;
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const idle = now - lastInput;
    if (autoTurntable && stage.view === "regal" && player.state.playing && !search.value && idle > IDLE_MS) setView("spieler");
    if (idle > 6000 && stage.view !== "regal" && !document.querySelector("dialog[open]")) document.body.classList.add("ruhig");
    // Nur Plattendrehen und Kerzenflackern: 30 Bilder. Ohne Musik und ohne Eingabe: 8 Bilder.
    const pause = lively ? 0 : player.state.playing || idle < REST_MS ? 30 : 120;
    if (now - last < pause) return;
    const dt = now - last;
    lively = stage.step(Math.max(0, Math.min(0.05 + pause / 1000, dt / 1000))) || idle < 300;
    last = now;
    stage.render();
    updateTag();
    if (pause === 0 && !document.hidden && dt < 1000) stage.watchSpeed(dt);
  };
  document.body.classList.add("da");
  requestAnimationFrame(frame);

  if (import.meta.env.DEV) Object.assign(window, { regal: { stage, updateTag, get player() { return player; } } });
}

async function toggleFullscreen() {
  if (inApp) {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const w = getCurrentWindow();
    await w.setFullscreen(!(await w.isFullscreen()));
  } else if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen().catch(() => {});
}

void start();
