import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { photoMaterial, prop, roundBox } from "./assets";
import { coverColors, onCoverLoaded } from "./covers";
import { Effects, type Quality } from "./effects";
import type { Playlist, Track } from "./library";
import { Receiver } from "./props";
import { FLOOR, Room } from "./room";
import { PITCH, Shelf, SLEEVE, WIDTH } from "./shelf";
import { Turntable } from "./turntable";

/** "zimmer" zeigt alles, "regal" ist zum Stöbern, "spieler" zum Zuschauen. */
export type View = "zimmer" | "regal" | "spieler";
export type Hit = { shelf: Shelf; index: number } | "spieler" | "lautstaerke" | null;
export const SEARCH = "suche";

const FOV = 32;
const TABLE = new THREE.Vector3(12.6, 4.6, 0.6);
const ROWS = 4;
const COLUMN = WIDTH + 0.62;
const { damp, clamp } = THREE.MathUtils;

/** Der ganze 3D-Raum. Weiß nichts von Spotify, nur von Reihen, Songs und "läuft gerade". */
export class Stage {
  private renderer: THREE.WebGLRenderer;
  private effects: Effects;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 160);
  private look = new THREE.Vector3();
  private wood = photoMaterial("wood", [1, 1], { color: "#a8a48a", roughness: 0.7, envMapIntensity: 1.4 });
  private brass = new THREE.MeshStandardMaterial({ color: "#a5834a", metalness: 0.9, roughness: 0.4 });
  private aura = new THREE.PointLight("#ffb46a", 19, 15, 1.7);
  private room = new Room();
  private cabinets = new THREE.Group();
  private shelves: Shelf[] = [];
  private search: Shelf;
  private table: Turntable;
  private receiver: Receiver;
  private dirty = true;
  private first = true;
  private time = 0;
  /** Welche Platte liegt auf: Album, oder der Song selbst */
  private record: string | null = null;
  private slow = 0;
  private quality: Quality = "hoch";
  /** Darf die App die Bildqualität selbst senken? */
  autoQuality = true;
  private shadowAge = 0;
  view: View = "zimmer";
  activeId = "";
  playing = false;
  volume = 0.6;
  progress: () => number = () => 0;
  onError: (e: Error) => void = () => {};
  onNeedle: (down: boolean) => void = () => {};
  onQuality: (q: Quality) => void = () => {};

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.8;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.16;
    this.scene.fog = new THREE.FogExp2("#120a07", 0.0065);
    this.effects = new Effects(this.renderer, this.scene, this.camera);

    this.search = new Shelf({ id: SEARCH, name: "Suche", tracks: [] }, this.wood, this.brass);
    this.search.group.visible = false;
    this.search.group.position.y = ROWS * PITCH;
    this.table = new Turntable(this.scene, this.wood);
    this.table.group.position.copy(TABLE);
    this.table.onReturned = (record) => {
      if (record !== this.record) for (const s of this.all) if (s.missing === record) s.setMissing(null);
      this.dirty = true;
    };
    this.receiver = new Receiver(this.wood);
    this.receiver.group.position.set(TABLE.x + 4.45, TABLE.y, 0.5);
    this.aura.position.set(TABLE.x - 3.1, TABLE.y + 3.6, 0.9);
    this.scene.add(this.room.group, this.cabinets, this.search.group, this.table.group, this.receiver.group, this.aura);
    this.furnish();
    onCoverLoaded(() => (this.dirty = true));
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  private furnish() {
    const furniture = this.room.furnish(() => {
      this.room.settle();
      this.dirty = true;
    });
    const lamp = prop("industrial_pipe_lamp", 0.95).then((lamp) => {
      lamp.position.set(TABLE.x - 3.35, TABLE.y, -1.1);
      lamp.rotation.y = 0.75;
      this.scene.add(lamp);
      this.dirty = true;
    }, console.warn);
    void Promise.all([furniture, lamp]).then(() => (this.reflect = 2));
  }

  /** Zähler bis zur nächsten Aufnahme der Spiegelungen */
  private reflect = 0;

  /** Fotografiert das Zimmer einmal rundum. Lack, Metall und Vinyl spiegeln danach das echte Zimmer. */
  private captureReflections() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const old = this.scene.environment;
    this.room.pose(true);
    this.scene.environment = pmrem.fromScene(this.scene, 0, 0.5, 90, { size: 256, position: new THREE.Vector3(12.5, 8.5, 9) }).texture;
    this.room.pose(false);
    this.mirrored = true;
    old?.dispose();
    this.dirty = true;
  }
  private mirrored = false;

  private get all() {
    return [this.search, ...this.shelves];
  }

  /** Sichtbare Reihen, spaltenweise von oben nach unten */
  get rows() {
    return this.search.group.visible ? this.all : this.shelves;
  }

  get active(): Shelf | undefined {
    return this.rows.find((s) => s.id === this.activeId);
  }

  get list(): Playlist[] {
    return this.shelves.map((s) => s.list);
  }

  setLibrary(library: Playlist[]) {
    for (const s of this.shelves) s.unmount();
    this.cabinets.clear();
    this.shelves = library.map((list, i) => {
      const s = new Shelf(list, this.wood, this.brass);
      s.group.position.set(-Math.floor(i / ROWS) * COLUMN, (ROWS - 1 - (i % ROWS)) * PITCH, 0);
      this.cabinets.add(s.group);
      return s;
    });
    // Leere Fächer füllen die letzte Spalte auf, darüber und darunter Deckel und Sockel.
    const columns = Math.max(1, Math.ceil(library.length / ROWS));
    for (let i = library.length; i < columns * ROWS; i++) {
      const s = new Shelf({ id: `leer-${i}`, name: " ", tracks: [] }, this.wood, this.brass);
      s.group.position.set(-Math.floor(i / ROWS) * COLUMN, (ROWS - 1 - (i % ROWS)) * PITCH, 0);
      this.cabinets.add(s.group);
    }
    for (let c = 0; c < columns; c++) {
      const top = new THREE.Mesh(roundBox(WIDTH + 0.6, 0.24, 3.8), this.wood);
      top.position.set(-c * COLUMN, ROWS * PITCH - 0.11, 0.1);
      const base = new THREE.Mesh(roundBox(WIDTH + 0.5, 1.5, 3.3), this.wood);
      base.position.set(-c * COLUMN, FLOOR + 0.75, 0);
      for (const m of [top, base]) m.castShadow = m.receiveShadow = true;
      this.cabinets.add(top, base);
    }
    this.room.setLeft(-(columns - 1) * COLUMN);
    this.activeId = library[Math.min(1, library.length - 1)]?.id ?? "";
    this.record = null;
    this.layout();
  }

  setPosters(tracks: Track[]) {
    this.room.setPosters(tracks);
    this.dirty = true;
  }

  setSearch(tracks: Track[] | null) {
    this.search.group.visible = !!tracks;
    if (tracks) {
      this.search.setTracks(tracks);
      this.search.focus = this.search.target = 0;
      this.search.setMissing(this.record);
      this.search.mount(() => {});
      this.activeId = SEARCH;
      this.view = "regal";
    } else if (this.activeId === SEARCH) {
      this.activeId = this.shelves[0]?.id ?? "";
    }
    this.layout();
  }

  private layout() {
    this.room.onShelf.position.y = (this.search.group.visible ? ROWS + 1 : ROWS) * PITCH + 0.02;
    this.dirty = true;
  }

  /** Dreht das Licht im ganzen Zimmer herunter. */
  setDim(on: boolean) {
    this.room.dimTarget = on ? 0 : 1;
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.effects.setQuality(q);
    this.dirty = true;
  }

  /** Song läuft: Platte aus der Reihe holen und auflegen. Bleibt es dasselbe Album, wandert nur die Nadel. */
  putOn(track: Track, shelfId: string | null) {
    const same = this.table.current;
    if (same && same.track.id === track.id) return;
    const byShelf = [...this.rows].sort((a, b) => +(b.id === shelfId) - +(a.id === shelfId));
    const shelf = byShelf.find((s) => s.find(track) >= 0);
    const item = shelf ? shelf.tracks[shelf.find(track)] : track;
    if (same && track.albumId && same.track.albumId === track.albumId) return;
    this.record = item.id;
    const home = new THREE.Object3D();
    if (shelf) {
      shelf.pose(shelf.find(track), home);
      home.position.add(shelf.group.position);
      // Steht die Platte gerade außerhalb des sichtbaren Bretts, kommt sie vom Rand.
      home.position.x = clamp(home.position.x, shelf.group.position.x - WIDTH / 2, shelf.group.position.x + WIDTH / 2);
    } else {
      home.position.set(TABLE.x - 9, FLOOR + 1.6, 9); // nicht im Regal, kommt aus der Kiste am Boden
    }
    for (const s of this.all) if (s.tracks.some((t) => t.id === item.id)) s.setMissing(item.id);
    this.table.put(track, item.id, home);
    coverColors(track, ({ accent }) => {
      this.auraGoal.set(accent).lerp(new THREE.Color("#ffb46a"), 0.45);
      this.dirty = true;
    });
    this.dirty = true;
  }
  private auraGoal = new THREE.Color("#ffb46a");

  // ---- Bedienung ----

  private ray = new THREE.Raycaster();
  private plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -1.7);

  /** Was liegt unter dem Zeiger? x und y von -1 bis 1. `keepRow` bleibt in der aktiven Reihe. */
  pick(x: number, y: number, keepRow = false): Hit {
    this.ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
    if (this.ray.intersectObject(this.receiver.group, true).length) return "lautstaerke";
    const p = this.ray.ray.intersectPlane(this.plane, new THREE.Vector3());
    if (!p) return null;
    const inside = (s: Shelf) => Math.abs(p.x - s.group.position.x) <= COLUMN / 2;
    if (keepRow && this.active?.tracks.length && inside(this.active)) return { shelf: this.active, index: this.active.indexAt(p.x) };
    if (p.x > TABLE.x - 4.2 && p.x < TABLE.x + 7 && p.y > TABLE.y - 1 && p.y < TABLE.y + 4) return "spieler";
    const row = this.rows.find((s) => inside(s) && p.y >= s.group.position.y - 0.2 && p.y < s.group.position.y + PITCH - 0.2);
    return row ? { shelf: row, index: row.indexAt(p.x) } : null;
  }

  focus(shelf: Shelf, index: number) {
    this.activeId = shelf.id;
    shelf.aim(index);
    this.dirty = true;
  }

  /** Nachbarreihe, auch quer zum nächsten Regal */
  moveRow(down: number, left = 0) {
    const a = this.active;
    if (!a) return;
    const x = a.group.position.x - left * COLUMN, y = a.group.position.y - down * PITCH;
    const next = [...this.rows].sort((s, t) => far(s) - far(t))[0];
    function far(s: Shelf) { return Math.hypot((s.group.position.x - x) * 2, s.group.position.y - y); }
    if (next) this.activeId = next.id;
    this.dirty = true;
  }

  /** Bildschirmposition für das Preisschild der herausgezogenen Platte */
  tag(): { track: Track; x: number; y: number } | null {
    const s = this.active;
    if (!s || this.view !== "regal" || !s.tracks.length) return null;
    const i = Math.round(s.target);
    const track = s.tracks[i];
    if (!track || track.id === s.missing) return null;
    s.pose(i, probe);
    probe.position.add(s.group.position);
    probe.position.y -= SLEEVE / 2 + 0.08;
    probe.position.z += 0.6;
    const p = probe.position.project(this.camera);
    return { track, x: ((p.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - p.y) / 2) * this.canvas.clientHeight };
  }

  // ---- Bild ----

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.effects.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.first = true;
    this.dirty = true;
  }

  private scroll = 6;

  private moveCamera(dt: number): boolean {
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const aspect = this.camera.aspect;
    let speed = 2.6;
    if (this.view === "zimmer") {
      const height = Math.max(27, 47 / aspect);
      goalLook.set(aspect > 1 ? 13 : 7, 8, 0);
      goalPos.set(goalLook.x - 4, 17, Math.min(58, height / (2 * tan)));
      speed = 1.6;
    } else if (this.view === "spieler") {
      const dist = Math.max(15.2, 10 / (2 * tan * aspect));
      goalLook.set(TABLE.x + (aspect > 1 ? 1.2 : 0), TABLE.y + 1.9, TABLE.z - 0.5);
      goalPos.set(-0.14, 0.36, 0.92).normalize().multiplyScalar(dist).add(goalLook);
      // Ganz leichtes Schwanken, als stünde man selbst davor
      goalPos.x += Math.sin(this.time * 0.17) * 0.55;
      goalPos.y += Math.sin(this.time * 0.13 + 1) * 0.28;
      speed = 1.9;
    } else {
      const wide = aspect > 1.45;
      const height = Math.max(11.6, (wide ? 20.4 : WIDTH + 1.6) / aspect);
      const x = this.active?.group.position.x ?? 0;
      const rowY = (this.active?.group.position.y ?? 0) + PITCH / 2;
      const total = (this.search.group.visible ? ROWS + 1 : ROWS) * PITCH;
      const lo = height / 2 - 2.8, hi = total - height / 2 + 1.9;
      // Nur so weit fahren, bis die gewählte Reihe frei zwischen Kopfzeile und Leiste steht.
      this.scroll = clamp(this.scroll, rowY - height / 2 + PITCH / 2 + 1.1, rowY + height / 2 - PITCH / 2 - 2.6);
      const y = (this.scroll = hi > lo ? clamp(this.scroll, lo, hi) : (lo + hi) / 2);
      goalLook.set(x + (wide && x === 0 ? 2.9 : 0), y, 0);
      goalPos.set(goalLook.x - 0.6, y + 1.1, 1.7 + height / (2 * tan));
    }
    if (this.first) {
      this.camera.position.copy(goalPos);
      this.look.copy(goalLook);
      this.first = false;
    }
    for (const a of ["x", "y", "z"] as const) {
      this.camera.position[a] = damp(this.camera.position[a], goalPos[a], speed, dt);
      this.look[a] = damp(this.look[a], goalLook[a], speed, dt);
    }
    this.camera.lookAt(this.look);
    this.camera.updateMatrixWorld();
    return this.camera.position.distanceTo(goalPos) > 0.03 || this.look.distanceTo(goalLook) > 0.03;
  }

  /** Nur Bretter in Kameranähe haben Platten. So bleiben auch hundert Playlists flüssig. */
  private stock() {
    if (this.active) Object.assign(Shelf.near, { x: this.active.group.position.x, y: this.active.group.position.y });
    const reach = this.view === "zimmer" ? 20 : 17;
    for (const s of this.shelves) {
      const dx = Math.abs(s.group.position.x - (this.view === "zimmer" ? 0 : this.look.x));
      if (dx < reach) s.mount(this.onError);
      else if (dx > reach + 8) s.unmount();
      s.group.visible = dx < 48;
    }
  }

  /** Ein Zeitschritt. true heißt: Hier bewegt sich etwas, das flüssig sein soll. */
  step(dt: number): boolean {
    this.time += dt;
    let moving = this.moveCamera(dt) || this.dirty;
    this.dirty = false;
    this.stock();
    for (const s of this.rows) moving = s.update(dt, this.view === "regal" && s.id === this.activeId) || moving;
    const before = this.table.needleDown;
    const table = this.table.update(dt, this.playing, this.progress());
    if (this.table.needleDown !== before) this.onNeedle(this.table.needleDown);
    if (this.reflect && !--this.reflect) this.captureReflections();
    this.scene.environmentIntensity = (this.mirrored ? 1.8 : 0.16) * this.room.brightness;
    this.aura.color.lerp(this.auraGoal, 1 - Math.exp(-1.5 * dt));
    this.room.update(dt, this.time);
    this.room.followKey(this.view === "zimmer" ? 0 : Math.min(0, this.look.x), 6);
    this.receiver.update(dt, this.time, this.playing && this.table.needleDown, this.volume);
    this.shadowAge += dt;
    // Schatten sind teuer. Bei reinem Drehen reichen zwei Aktualisierungen je Sekunde.
    if (moving || table || this.shadowAge > 0.5) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowAge = 0;
    }
    return moving || table;
  }

  render() {
    const from = this.camera.position;
    const at = this.view === "spieler" ? from.distanceTo(focusAt.set(TABLE.x + 0.5, TABLE.y + 0.8, TABLE.z + 0.6)) : from.z - (this.view === "regal" ? 3 : 1.5);
    this.effects.focus(at, { spieler: 0.5, regal: 0.3, zimmer: 0.12 }[this.view]);
    this.effects.render(this.time);
  }

  /** Läuft es zu zäh, schaltet das Zimmer selbst eine Stufe herunter. */
  watchSpeed(ms: number) {
    this.slow = clamp(this.slow + (ms > 30 ? 1 : -1.5), 0, 90);
    if (!this.autoQuality || this.slow < 90 || this.quality === "sparsam") return;
    this.slow = 0;
    this.setQuality(this.quality === "hoch" ? "mittel" : "sparsam");
    this.onQuality(this.quality);
  }
}

const goalPos = new THREE.Vector3(), goalLook = new THREE.Vector3();
const focusAt = new THREE.Vector3();
const probe = new THREE.Object3D();
