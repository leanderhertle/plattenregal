import * as THREE from "three";
import { coverTexture, plateTexture, SpineTexture } from "./covers";
import type { Track } from "./library";
import type { Theme } from "./theme";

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

/** Ein Regalbrett. `focus` ist eine Kommazahl, dadurch gleiten die Platten weich vorbei. */
export class Shelf {
  readonly group = new THREE.Group();
  tracks: Track[] = [];
  focus = 0;
  target = 0;
  private active = 0;
  /** Song, der gerade auf dem Plattenspieler liegt und hier eine Lücke lässt. */
  missing: string | null = null;
  private slots = Array.from({ length: SLOTS }, () => new Sleeve());
  private plate: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private stale = true;

  constructor(readonly id: string, public name: string, wood: THREE.Material, back: THREE.Material) {
    const add = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
      const geometry = new THREE.BoxGeometry(w, h, d);
      if (h > w) {
        // Seitenwände: Maserung senkrecht
        const uv = geometry.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 0.6, uv.getX(i));
      }
      const mesh = new THREE.Mesh(geometry, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    };
    const side = WIDTH / 2 + 0.15;
    add(WIDTH + 0.6, BOARD, DEPTH + 0.3, 0, -BOARD / 2, 0.1, wood);
    add(0.3, PITCH, DEPTH + 0.3, -side, PITCH / 2 - BOARD, 0.1, wood);
    add(0.3, PITCH, DEPTH + 0.3, side, PITCH / 2 - BOARD, 0.1, wood);
    add(WIDTH, PITCH, 0.1, 0, PITCH / 2 - BOARD, -DEPTH / 2, back);
    this.plate = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.34), new THREE.MeshStandardMaterial({ roughness: 0.6 }));
    this.plate.position.set(-WIDTH / 2 + 1.5, -0.11, DEPTH / 2 + 0.26);
    this.group.add(this.plate);
    for (const s of this.slots) this.group.add(s.mesh);
  }

  setTheme(t: Theme) {
    this.plate.material.map?.dispose();
    this.plate.material.map = plateTexture(this.name, t.plate.bg, t.plate.ink);
    this.plate.material.needsUpdate = true;
  }

  setTracks(tracks: Track[]) {
    this.tracks = tracks;
    this.focus = this.target = Math.min(Math.floor(tracks.length / 2), 14);
    this.stale = true;
  }

  setMissing(id: string | null) {
    if (id !== this.missing) this.stale = true;
    this.missing = id;
  }

  /** Weltposition entlang des Bretts → Plattennummer */
  indexAt(x: number) {
    const [a, b] = this.range();
    return THREE.MathUtils.clamp((x - a) / (b - a || 1), 0, 1) * Math.max(0, this.tracks.length - 1);
  }

  private range(): [number, number] {
    const left = -WIDTH / 2 + MARGIN;
    return [left, Math.min(WIDTH / 2 - MARGIN, left + (this.tracks.length - 1) * SPACING)];
  }

  pose(i: number, out: THREE.Object3D) {
    const [a, b] = this.range();
    const n = this.tracks.length;
    const d = i - this.focus;
    const near = bell(d, 0.42) * this.active;
    const wide = bell(d, 2.4) * this.active;
    const centre = a + (b - a) * (n > 1 ? this.focus / (n - 1) : 0);
    out.position.set(centre + d * SPACING + this.active * 0.42 * Math.tanh(d / 0.9), SLEEVE / 2 + 0.01 + near * 0.12, wide * 0.45 + near * 2.7);
    // Am Rand rückt das große Cover nach innen, damit es ganz im Bild bleibt.
    out.position.x += near * (THREE.MathUtils.clamp(out.position.x, 2 - WIDTH / 2, WIDTH / 2 - 2) - out.position.x);
    out.rotation.set(0, -(near * 1.08 + wide * 0.16), 0);
  }

  /** Liefert true, solange sich noch etwas bewegt. */
  update(dt: number, isActive: boolean): boolean {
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
    for (let i = lo; i <= hi; i++) {
      const s = this.slots[i % SLOTS];
      this.pose(i, dummy);
      if (Math.abs(dummy.position.x) > WIDTH / 2 - THICK || this.tracks[i].id === this.missing) continue;
      s.set(this.tracks[i]);
      s.mesh.visible = true;
      s.mesh.position.copy(dummy.position);
      s.mesh.rotation.copy(dummy.rotation);
      s.showCover(dummy.rotation.y < -0.02);
    }
    return true;
  }
}

const dummy = new THREE.Object3D();
