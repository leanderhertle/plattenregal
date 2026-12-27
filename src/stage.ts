import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { onCoverLoaded, woodTexture } from "./covers";
import type { Playlist, Track } from "./library";
import { PITCH, Shelf, SLEEVE, WIDTH } from "./shelf";
import { THEMES, type Theme, type ThemeName } from "./theme";
import { Turntable } from "./turntable";

export type View = "regal" | "spieler";
export const SEARCH = "suche";

const FOV = 32;
const TABLE = new THREE.Vector3(12.6, 4.6, 0.6);
const { damp, clamp } = THREE.MathUtils;

/** Der ganze 3D-Raum. Weiß nichts von Spotify, nur von Reihen, Songs und "läuft gerade". */
export class Stage {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 90);
  private look = new THREE.Vector3();
  private wood = new THREE.MeshStandardMaterial();
  private back = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  private wall = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  private floor = new THREE.MeshStandardMaterial({ roughness: 0.7 });
  private lamp = new THREE.SpotLight("#fff", 1000, 70, 0.6, 1);
  private glow = new THREE.PointLight("#fff", 70, 14);
  private shelves: Shelf[] = [];
  private search: Shelf;
  private top: THREE.Mesh;
  private table: Turntable;
  private theme: Theme = THEMES.holz;
  private dirty = true;
  private first = true;
  private scroll = 6;
  private playingId: string | null = null;
  view: View = "regal";
  activeId = "";
  playing = false;
  progress: () => number = () => 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    const wall = new THREE.Mesh(new THREE.PlaneGeometry(140, 90), this.wall);
    wall.position.set(0, 20, -2.6);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(140, 60).rotateX(-Math.PI / 2), this.floor);
    floor.position.set(0, -1.7, 20);
    wall.receiveShadow = floor.receiveShadow = true;
    this.top = new THREE.Mesh(new THREE.BoxGeometry(WIDTH + 0.6, 0.22, 3.7), this.wood);
    this.top.castShadow = true;
    const base = new THREE.Mesh(new THREE.BoxGeometry(WIDTH + 0.2, 1.5, 3.2), this.wood);
    base.position.set(0, -0.95, 0);
    base.castShadow = base.receiveShadow = true;

    this.lamp.castShadow = true;
    this.lamp.shadow.mapSize.set(2048, 2048);
    this.lamp.shadow.bias = -0.0004;
    this.lamp.shadow.normalBias = 0.03;
    this.lamp.shadow.radius = 5;
    this.lamp.shadow.camera.near = 6;
    this.glow.position.set(TABLE.x + 4.6, TABLE.y + 4, 2);

    this.search = new Shelf(SEARCH, "Suche", this.wood, this.back);
    this.search.group.visible = false;
    this.table = new Turntable(this.scene, this.wood);
    this.table.group.position.copy(TABLE);
    this.table.onReturned = (t) => {
      if (t.id !== this.playingId) for (const s of this.all) if (s.missing === t.id) s.setMissing(null);
      this.dirty = true;
    };
    this.scene.add(wall, floor, base, this.top, this.lamp, this.lamp.target, this.glow, this.search.group, this.table.group);
    onCoverLoaded(() => (this.dirty = true));
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  private get all() {
    return [this.search, ...this.shelves];
  }

  /** Sichtbare Reihen von oben nach unten */
  get rows() {
    return this.search.group.visible ? this.all : this.shelves;
  }

  get active(): Shelf | undefined {
    return this.rows.find((s) => s.id === this.activeId);
  }

  setLibrary(library: Playlist[]) {
    for (const s of this.shelves) s.group.removeFromParent();
    this.shelves = library.map((p, i) => {
      const s = new Shelf(p.id, p.name, this.wood, this.back);
      s.setTracks(p.tracks);
      s.group.position.y = (library.length - 1 - i) * PITCH;
      this.scene.add(s.group);
      return s;
    });
    this.search.group.position.y = library.length * PITCH;
    this.activeId = library[Math.min(2, library.length - 1)]?.id ?? "";
    this.setTheme(this.theme);
    this.layout();
  }

  setSearch(tracks: Track[] | null) {
    this.search.group.visible = !!tracks;
    if (tracks) {
      this.search.setTracks(tracks);
      this.search.focus = this.search.target = 0;
      this.search.setMissing(this.playingId);
      this.activeId = SEARCH;
      this.view = "regal";
    } else if (this.activeId === SEARCH) {
      this.activeId = this.shelves[0]?.id ?? "";
    }
    this.layout();
  }

  private layout() {
    this.top.position.set(0, this.rows.length * PITCH - 0.11, 0.1);
    this.lamp.position.set(-5, this.rows.length * PITCH + 4, 23);
    this.lamp.target.position.set(4, this.rows.length * PITCH * 0.42, 0);
    this.dirty = true;
  }

  setTheme(name: ThemeName | Theme) {
    const t = (this.theme = typeof name === "string" ? THEMES[name] : name);
    this.wood.map?.dispose();
    this.wood.map = woodTexture(t.wood.base, t.wood.dark, t.wood.grain);
    this.wood.roughness = t.wood.roughness;
    this.wood.needsUpdate = true;
    this.back.color.set(t.back);
    this.wall.color.set(t.wall);
    this.floor.color.set(t.floor);
    this.lamp.color.set(t.lamp);
    this.glow.color.set(t.lamp);
    this.lamp.intensity = t.lampPower;
    this.scene.environmentIntensity = t.ambient;
    this.table.setTheme(t);
    for (const s of this.all) s.setTheme(t);
    this.dirty = true;
  }

  /** Song läuft: Platte aus der Reihe holen und auflegen. */
  putOn(track: Track, shelfId: string | null) {
    if (track.id === this.playingId) return;
    this.playingId = track.id;
    const home = new THREE.Object3D();
    const shelf = [...this.rows].sort((a, b) => +(b.id === shelfId) - +(a.id === shelfId)).find((s) => s.tracks.some((t) => t.id === track.id));
    if (shelf) {
      shelf.pose(shelf.tracks.findIndex((t) => t.id === track.id), home);
      home.position.add(shelf.group.position);
      // Steht die Platte gerade außerhalb des sichtbaren Bretts, kommt sie vom Rand.
      home.position.x = clamp(home.position.x, -WIDTH / 2, WIDTH / 2);
    } else {
      home.position.set(TABLE.x - 6, TABLE.y + 8, 4); // unbekannter Song, kommt von oben
    }
    for (const s of this.all) if (s.tracks.some((t) => t.id === track.id)) s.setMissing(track.id);
    this.table.put(track, home);
    this.dirty = true;
  }

  // ---- Bedienung ----

  private ray = new THREE.Raycaster();
  private plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -1.7);

  /** Welche Platte liegt unter dem Zeiger? x und y von -1 bis 1. `keepRow` bleibt in der aktiven Reihe. */
  pick(x: number, y: number, keepRow = false): { shelf: Shelf; index: number } | "spieler" | null {
    this.ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
    const p = this.ray.ray.intersectPlane(this.plane, new THREE.Vector3());
    if (!p) return null;
    if (keepRow && this.active?.tracks.length && Math.abs(p.x) <= WIDTH / 2 + 0.3) return { shelf: this.active, index: this.active.indexAt(p.x) };
    if (p.x > TABLE.x - 4.2 && p.y > TABLE.y - 1 && p.y < TABLE.y + 4) return "spieler";
    if (Math.abs(p.x) > WIDTH / 2 + 0.3) return null;
    const row = this.rows.find((s) => p.y >= s.group.position.y - 0.2 && p.y < s.group.position.y + PITCH - 0.2);
    return row && row.tracks.length ? { shelf: row, index: row.indexAt(p.x) } : null;
  }

  focus(shelf: Shelf, index: number) {
    this.activeId = shelf.id;
    shelf.target = clamp(Math.round(index), 0, Math.max(0, shelf.tracks.length - 1));
    this.dirty = true;
  }

  moveRow(step: number) {
    const rows = this.rows;
    const i = rows.findIndex((s) => s.id === this.activeId);
    const next = rows[clamp(i + step, 0, rows.length - 1)];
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
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.first = true;
    this.dirty = true;
  }

  private moveCamera(dt: number): boolean {
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const aspect = this.camera.aspect;
    if (this.view === "spieler") {
      const dist = Math.max(13.2, 8.2 / (2 * tan * aspect));
      goalLook.set(TABLE.x + 0.1, TABLE.y + 1.05, TABLE.z - 0.5);
      goalPos.set(-0.12, 0.42, 0.9).normalize().multiplyScalar(dist).add(goalLook);
    } else {
      const wide = aspect > 1.45;
      const height = Math.max(11.6, (wide ? 20.4 : WIDTH + 1.6) / aspect);
      const total = this.rows.length * PITCH;
      const rowY = (this.active?.group.position.y ?? 0) + PITCH / 2;
      const lo = height / 2 - 3.4, hi = total - height / 2 + 1.6;
      // Nur so weit fahren, bis die gewählte Reihe frei zwischen Kopfzeile und Leiste steht.
      this.scroll = clamp(this.scroll, rowY - height / 2 + PITCH / 2 + 1.1, rowY + height / 2 - PITCH / 2 - 2.6);
      const y = (this.scroll = hi > lo ? clamp(this.scroll, lo, hi) : (lo + hi) / 2);
      goalLook.set(wide ? 2.9 : 0, y, 0);
      goalPos.set(goalLook.x - 0.6, y + 1.1, 1.7 + height / (2 * tan));
    }
    if (this.first) {
      this.camera.position.copy(goalPos);
      this.look.copy(goalLook);
    }
    this.first = false;
    for (const a of ["x", "y", "z"] as const) {
      this.camera.position[a] = damp(this.camera.position[a], goalPos[a], 2.6, dt);
      this.look[a] = damp(this.look[a], goalLook[a], 2.6, dt);
    }
    this.camera.lookAt(this.look);
    this.camera.updateMatrixWorld();
    return this.camera.position.distanceTo(goalPos) > 0.004 || this.look.distanceTo(goalLook) > 0.004;
  }

  /**
   * Ein Zeitschritt. "ruhe" heißt: Das Bild ist noch aktuell und muss nicht neu
   * gezeichnet werden. "dreht" heißt: Nur die Platte dreht sich, 30 Bilder reichen.
   */
  step(dt: number): "ruhe" | "dreht" | "bewegt" {
    let moving = this.dirty || this.moveCamera(dt);
    if (this.dirty) this.moveCamera(dt);
    this.dirty = false;
    for (const s of this.rows) moving = s.update(dt, this.view === "regal" && s.id === this.activeId) || moving;
    const spinning = this.table.update(dt, this.playing, this.progress());
    return moving ? "bewegt" : spinning ? "dreht" : "ruhe";
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}

const goalPos = new THREE.Vector3(), goalLook = new THREE.Vector3();
const probe = new THREE.Object3D();
