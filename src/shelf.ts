import * as THREE from "three";
import { coverTexture, plateTexture, SpineTexture } from "./covers";
import type { Playlist, Track } from "./library";

export const SLEEVE = 3.1;
export const PITCH = 3.95;
export const WIDTH = 13;
const THICK = 0.13;
const SPACING = 0.19;
const DEPTH = 3.4;
const BOARD = 0.22;
const MARGIN = 0.95;
const SLOTS = 76;

/** Hülle mit nur einer Textur: Der Rücken zeigt die Schrift, der Rest die Grundfarbe. */
export const sleeveGeometry = (() => {
  const g = new THREE.BoxGeometry(THICK, SLEEVE, SLEEVE);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) if (i < 16 || i > 19) uv.setXY(i, 0.5, 0.992);
  return g;
})();

export const coverGeometry = new THREE.PlaneGeometry(SLEEVE, SLEEVE).rotateY(Math.PI / 2).translate(THICK / 2 + 0.004, 0, 0);

export class Sleeve {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  readonly cover: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private spine = new SpineTexture();
  track: Track | null = null;

  constructor() {
    this.mesh = new THREE.Mesh(sleeveGeometry, new THREE.MeshStandardMaterial({ map: this.spine.map, roughness: 0.7 }));
    this.cover = new THREE.Mesh(coverGeometry, new THREE.MeshStandardMaterial({ roughness: 0.55 }));
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.cover.receiveShadow = true;
    this.cover.visible = false;
    this.mesh.add(this.cover);
  }

  set(track: Track) {
    if (this.track?.id === track.id) return;
    this.track = track;
    this.spine.draw(track);
    this.cover.visible = false;
  }

  showCover(on: boolean) {
    if (on && this.track && !this.cover.visible) {
      const map = coverTexture(this.track);
      if (this.cover.material.map !== map) {
        this.cover.material.map = map;
        this.cover.material.needsUpdate = true;
      }
    }
    this.cover.visible = on;
  }
}

const bell = (d: number, w: number) => Math.exp(-(d * d) / (2 * w * w));

/** Vorrat an Hüllen. Nur sichtbare Bretter leihen sich welche aus. */
const spare: Sleeve[] = [];

/** Unsichtbar im Bild, wirft aber den Schatten der ganzen Reihe. Spart hunderte Einzelschatten. */
const shadowOnly = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

/** Ein Regalbrett. `focus` ist eine Kommazahl, dadurch gleiten die Platten weich vorbei. */
export class Shelf {
  /** Wo gerade hingeschaut wird. Nahe Bretter laden zuerst. */
  static near = { x: 0, y: 8 };
  readonly group = new THREE.Group();
  focus = 0;
  target = 0;
  private active = 0;
  /** Platte, die gerade auf dem Plattenspieler liegt und hier eine Lücke lässt. */
  missing: string | null = null;
  private slots: Sleeve[] = [];
  private row = new THREE.Mesh(new THREE.BoxGeometry(1, SLEEVE, SLEEVE).translate(0.5, SLEEVE / 2, 0), shadowOnly);
  private stale = true;
  private touched = false;
  private started = false;
  loading = false;

  constructor(readonly list: Playlist, wood: THREE.Material, brass: THREE.Material) {
    const add = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const geometry = new THREE.BoxGeometry(w, h, d);
      const uv = geometry.attributes.uv;
      const pos = geometry.attributes.position, nor = geometry.attributes.normal;
      const shift = (list.id.length * 0.37 + y) % 1;
      // Maserung läuft immer der Länge nach, eine Kachel ist etwa 60 cm breit.
      for (let i = 0; i < uv.count; i++) {
        const long = h > w ? pos.getY(i) : pos.getX(i);
        const across = Math.abs(nor.getZ(i)) > 0.5 ? (h > w ? pos.getX(i) : pos.getY(i)) : pos.getZ(i);
        uv.setXY(i, long / 6 + shift, across / 6 + shift);
      }
      const mesh = new THREE.Mesh(geometry, wood);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    };
    const side = WIDTH / 2 + 0.15;
    add(WIDTH + 0.6, BOARD, DEPTH + 0.3, 0, -BOARD / 2, 0.1);
    add(0.3, PITCH, DEPTH + 0.3, -side, PITCH / 2 - BOARD, 0.1);
    add(0.3, PITCH, DEPTH + 0.3, side, PITCH / 2 - BOARD, 0.1);
    add(WIDTH, PITCH, 0.1, 0, PITCH / 2 - BOARD, -DEPTH / 2);
    // Messingschild mit dem Namen der Playlist
    const map = plateTexture(list.name, "#a5834a", "#1c1209");
    const plate = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.32, 0.03), [brass, brass, brass, brass, new THREE.MeshStandardMaterial({ map, metalness: 0.6, roughness: 0.42 }), brass]);
    plate.position.set(-WIDTH / 2 + 1.5, -0.11, DEPTH / 2 + 0.27);
    this.row.castShadow = true;
    this.group.add(plate, this.row);
  }

  get id() { return this.list.id; }
  get tracks() { return this.list.tracks; }

  /** Holt Hüllen aus dem Vorrat und lädt beim ersten Mal die Songs. */
  mount(onError: (e: Error) => void) {
    if (!this.slots.length) {
      this.slots = Array.from({ length: SLOTS }, () => spare.pop() ?? new Sleeve());
      for (const s of this.slots) this.group.add(s.mesh);
      this.stale = true;
    }
    if (this.started || !this.list.load) return;
    this.started = this.loading = true;
    enqueue(this, () => this.list.load!((tracks) => this.setTracks(tracks)))
      .catch((e) => {
        this.started = false;
        onError(e);
      })
      .finally(() => {
        this.loading = false;
        this.stale = true;
      });
  }

  unmount() {
    for (const s of this.slots) {
      s.mesh.removeFromParent();
      s.mesh.visible = false;
    }
    spare.push(...this.slots);
    this.slots = [];
  }

  setTracks(tracks: Track[]) {
    this.list.tracks = tracks;
    if (!this.touched) this.focus = this.target = Math.min(Math.floor(tracks.length / 2), 14);
    this.target = Math.min(this.target, Math.max(0, tracks.length - 1));
    this.stale = true;
  }

  aim(index: number) {
    this.touched = true;
    this.target = THREE.MathUtils.clamp(Math.round(index), 0, Math.max(0, this.tracks.length - 1));
  }

  /** Platte zu einem Song: der Song selbst oder sein Album. */
  find(track: Track) {
    const i = this.tracks.findIndex((t) => t.id === track.id);
    return i >= 0 ? i : this.tracks.findIndex((t) => t.isAlbum && t.albumId === track.albumId);
  }

  setMissing(id: string | null) {
    if (id !== this.missing) this.stale = true;
    this.missing = id;
  }

  /** Position entlang des Bretts → Plattennummer */
  indexAt(x: number) {
    const [a, b] = this.range();
    return THREE.MathUtils.clamp((x - this.group.position.x - a) / (b - a || 1), 0, 1) * Math.max(0, this.tracks.length - 1);
  }

  private range(): [number, number] {
    const left = -WIDTH / 2 + MARGIN;
    return [left, Math.max(left, Math.min(WIDTH / 2 - MARGIN, left + (this.tracks.length - 1) * SPACING))];
  }

  pose(i: number, out: THREE.Object3D) {
    const [a, b] = this.range();
    const n = this.tracks.length;
    const d = i - this.focus;
    const near = bell(d, 0.42) * this.active;
    const wide = bell(d, 2.4) * this.active;
    const centre = a + (b - a) * (n > 1 ? this.focus / (n - 1) : 0);
    // Kleine Unregelmäßigkeiten, denn von Hand einsortierte Platten stehen nie ganz bündig.
    const loose = Math.sin(i * 12.9898) * 0.5;
    out.position.set(centre + d * SPACING + this.active * 0.42 * Math.tanh(d / 0.9), SLEEVE / 2 + 0.01 + near * 0.12, loose * 0.16 + wide * 0.45 + near * 2.7);
    // Am Rand rückt das große Cover nach innen, damit es ganz im Bild bleibt.
    out.position.x += near * (THREE.MathUtils.clamp(out.position.x, 2 - WIDTH / 2, WIDTH / 2 - 2) - out.position.x);
    out.rotation.set(0, -(near * 1.08 + wide * 0.16), Math.sin(i * 78.233) * 0.012 * (1 - near));
  }

  /** Liefert true, solange sich noch etwas bewegt. */
  update(dt: number, isActive: boolean): boolean {
    if (!this.slots.length) return false;
    const goal = isActive && this.tracks.length ? 1 : 0;
    const settled = Math.abs(this.active - goal) < 0.002 && Math.abs(this.focus - this.target) < 0.002;
    if (settled && !this.stale) return false;
    this.stale = false;
    this.active = settled ? goal : THREE.MathUtils.damp(this.active, goal, 9, dt);
    this.focus = settled ? this.target : THREE.MathUtils.damp(this.focus, this.target, 13, dt);

    const n = this.tracks.length;
    const lo = Math.max(0, Math.floor(this.focus) - SLOTS);
    const hi = Math.min(n - 1, Math.floor(this.focus) + SLOTS);
    for (const s of this.slots) s.mesh.visible = false;
    let from = Infinity, to = -Infinity;
    for (let i = lo; i <= hi; i++) {
      const s = this.slots[i % SLOTS];
      this.pose(i, dummy);
      if (Math.abs(dummy.position.x) > WIDTH / 2 - THICK || this.tracks[i].id === this.missing) continue;
      from = Math.min(from, dummy.position.x);
      to = Math.max(to, dummy.position.x);
      s.set(this.tracks[i]);
      s.mesh.visible = true;
      s.mesh.position.copy(dummy.position);
      s.mesh.rotation.copy(dummy.rotation);
      s.mesh.castShadow = dummy.position.z > 0.3;
      s.showCover(dummy.rotation.y < -0.02);
    }
    this.row.visible = to > from;
    this.row.position.x = from;
    this.row.scale.x = Math.max(0.01, to - from);
    return true;
  }
}

/** Höchstens zwei Bretter laden gleichzeitig, sonst bremst Spotify. */
const queue: { shelf: Shelf; run: () => void }[] = [];
let running = 0;
function enqueue(shelf: Shelf, job: () => Promise<void>) {
  return new Promise<void>((resolve, reject) => {
    const run = () => {
      running++;
      job().then(resolve, reject).finally(() => {
        running--;
        const far = ({ shelf: { group: g } }: { shelf: Shelf }) => Math.hypot(g.position.x - Shelf.near.x, g.position.y - Shelf.near.y);
        queue.sort((a, b) => far(b) - far(a));
        queue.pop()?.run();
      });
    };
    if (running < 2) run();
    else queue.push({ shelf, run });
  });
}

const dummy = new THREE.Object3D();
