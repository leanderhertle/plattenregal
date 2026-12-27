import * as THREE from "three";
import { bouncedLight, photoMaterial, prop } from "./assets";
import { coverTexture } from "./covers";
import type { Track } from "./library";
import { beerBottle, chesterfield, glassLamp, guitar } from "./furniture";
import { amplifier, blinds, flames, neon, rug, RUGS } from "./props";

export const FLOOR = -1.7;
export const CEILING = 27;
export const BACK = -2.6;
const RIGHT = 40;
const LAMP = new THREE.Vector3(20.6, 18.3, 7);
const FRONT = 62;
/** Kantenlänge der Mauertextur, sie zeigt zwölf Reihen Ziegel */
const BRICK = 8.2;

/** Hellster Wert je Lichtkarte, siehe werkzeug/licht.py */
const BOUNCE: Record<string, number> = { back: 0.4892, right: 0.0603, floor: 0.0618, ceiling: 0.0745, rug1: 0.0698, rug2: 0.0489 };

/** Etwas heller als berechnet, so wie eine Kamera im Dunkeln länger belichtet. */
const LIFT = 4.5;

/** Wände, Boden, Möbel und Licht. Alles, was nicht zum Regal oder Plattenspieler gehört. */
export class Room {
  readonly group = new THREE.Group();
  /** Steht oben auf dem ersten Regal und fährt mit hoch, wenn das Suchbrett dazukommt. */
  readonly onShelf = new THREE.Group();
  /** Rückt nach links, je mehr Regale es gibt. */
  private leftSide = new THREE.Group();
  private neonSign = neon();
  private lamp = glassLamp();
  /** Drei Lichter hinter der Schrift, damit die Wand gleichmäßig glüht */
  private neonLights = [-3.2, 0, 3.2].map((x) => {
    const l = new THREE.PointLight("#ff3a20", 16, 26, 1.9);
    l.position.set(13 + x, 12, BACK + 1.1);
    return l;
  });
  private glow = new THREE.PointLight("#ffb066", 26, 40, 1.9);
  private candle = new THREE.PointLight("#ff9340", 60, 22, 1.8);
  private key = new THREE.SpotLight("#ffd8b0", 1900, 70, 0.62, 1);
  private fill = new THREE.SpotLight("#ffcfa0", 2400, 60, 0.72, 1);
  private moon = new THREE.SpotLight("#7f9dff", 900, 90, 0.36, 0.4);
  private posters: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
  private flames = flames();
  private dust: THREE.Points;
  /** Große Flächen, für die Blender das zurückgeworfene Licht berechnet hat */
  readonly planes: Record<string, THREE.Mesh>;
  private lit: [THREE.MeshStandardMaterial, number][] = [];
  private dim = 1;
  /** 1 = an, 0 = Schlummerlicht */
  dimTarget = 1;

  constructor() {
    const plane = (w: number, h: number, m: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
      mesh.receiveShadow = true;
      return mesh;
    };
    const height = CEILING - FLOOR;
    const long = 60; // Bis hier reicht das vorberechnete Licht, links davon geht es ohne weiter.
    const extra = 200;
    const brick = photoMaterial("brick", [long / BRICK, height / BRICK], { color: "#a3887c", normalScale: new THREE.Vector2(1.5, 1.5) });
    const back = plane(long, height, brick);
    back.position.set(RIGHT - long / 2, FLOOR + height / 2, BACK);
    const plaster = new THREE.MeshStandardMaterial({ color: "#2a1f1c", roughness: 0.95 });
    const right = plane(FRONT, height, plaster);
    right.rotation.y = -Math.PI / 2;
    right.position.set(RIGHT, FLOOR + height / 2, BACK + FRONT / 2);
    const left = plane(FRONT, height, plaster);
    left.rotation.y = Math.PI / 2;
    left.position.set(-9, FLOOR + height / 2, BACK + FRONT / 2);
    const floor = plane(long, FRONT, photoMaterial("floor", [long / 20, FRONT / 20], { color: "#94755f", roughness: 0.7 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(RIGHT - long / 2, FLOOR, BACK + FRONT / 2);
    const more = (h: number, name: string, tile: number, like: THREE.Mesh, look: THREE.MeshStandardMaterialParameters) => {
      const m = plane(extra, h, photoMaterial(name, [extra / tile, h / tile], look));
      m.rotation.copy(like.rotation);
      m.position.copy(like.position).setX(RIGHT - long - extra / 2);
      this.group.add(m);
    };
    more(height, "brick", BRICK, back, { color: "#a3887c", normalScale: new THREE.Vector2(1.5, 1.5) });
    more(FRONT, "floor", 20, floor, { color: "#94755f", roughness: 0.7 });
    const ceiling = plane(long, FRONT, new THREE.MeshStandardMaterial({ color: "#17110f", roughness: 1 }));
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(RIGHT - long / 2, CEILING, BACK + FRONT / 2);
    const skirting = new THREE.Mesh(new THREE.BoxGeometry(long + extra, 1, 0.25), new THREE.MeshStandardMaterial({ color: "#1d1310", roughness: 0.6 }));
    skirting.position.set(RIGHT - (long + extra) / 2, FLOOR + 0.5, BACK + 0.12);
    this.leftSide.add(left);
    this.group.add(back, right, floor, ceiling, skirting, this.leftSide, this.onShelf);

    const big = rug(27, 18, RUGS.rot, "gross");
    big.position.set(12, FLOOR, 13.2);
    big.rotation.y = 0.05;
    const small = rug(14, 7.4, RUGS.blau, "klein");
    small.position.set(28.5, FLOOR + 0.1, 6.8);
    small.rotation.y = -0.28;
    this.group.add(big, small);

    const strat = guitar();
    strat.position.set(21.3, FLOOR, 3.6);
    strat.rotation.y = -0.22;
    const amp = amplifier();
    amp.position.set(25.6, FLOOR, 0.1);
    amp.rotation.y = -0.06;
    const sofa = chesterfield();
    sofa.position.set(13.8, FLOOR, 23.8);
    this.group.add(strat, amp, sofa);
    for (const [i, [x, z]] of [[15.6, 14.6], [17.6, 13.4], [19.2, 12.2]].entries()) {
      const b = beerBottle(`bier${i}`);
      b.position.set(x, FLOOR + 5.19, z);
      this.group.add(b);
    }
    this.lamp.group.position.copy(LAMP);
    this.group.add(this.lamp.group);

    this.neonSign.group.position.set(13.2, 10.9, BACK + 0.45);
    this.group.add(this.neonSign.group);

    // Gerahmte Cover aus der eigenen Bibliothek
    const frame = new THREE.MeshStandardMaterial({ color: "#0f0c0b", roughness: 0.4 });
    for (const [x, y, size] of [[22.6, 13.9, 4.4], [27.9, 14.7, 5.6], [22.9, 19.3, 3.6]]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(size + 0.5, size + 0.5, 0.22), frame);
      f.position.set(x, y, BACK + 0.13);
      f.rotation.z = (x % 1) * 0.02 - 0.008;
      f.castShadow = true;
      const p = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshPhysicalMaterial({ roughness: 0.55, clearcoat: 0.8, clearcoatRoughness: 0.06, color: "#777" }));
      p.position.z = 0.115;
      f.add(p);
      this.posters.push(p);
      this.group.add(f);
    }

    this.planes = { back, right, floor, ceiling, rug1: big.children[0] as THREE.Mesh, rug2: small.children[0] as THREE.Mesh };

    // Direktes Licht kommt live von den Lampen, das zurückgeworfene liegt fertig berechnet auf den Flächen.
    const none = new THREE.CubeTexture();
    for (const [name, mesh] of Object.entries(this.planes)) {
      const m = mesh.material as THREE.MeshStandardMaterial;
      m.lightMap = bouncedLight(name);
      m.lightMapIntensity = BOUNCE[name] * LIFT;
      if (name !== "floor") m.envMap = none;
      this.lit.push([m, BOUNCE[name] * LIFT]);
    }

    // ---- Licht ----
    this.key.position.set(-3, 25.5, 19);
    this.key.target.position.set(1, 6, 0);
    this.fill.position.set(20.5, 24.5, 14);
    this.fill.target.position.set(19, 0, 4);
    for (const l of [this.key, this.fill]) {
      l.castShadow = true;
      l.shadow.mapSize.set(2048, 2048);
      l.shadow.bias = -0.0003;
      l.shadow.normalBias = 0.04;
      l.shadow.radius = 6;
      l.shadow.camera.near = 4;
      l.shadow.camera.far = 60;
    }
    this.moon.position.set(6, 21, 56);
    this.moon.target.position.set(32, 11, BACK);
    this.moon.map = blinds();
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(1024, 1024);
    this.moon.shadow.camera.near = 10;
    this.glow.position.copy(LAMP);
    this.candle.position.set(34.5, 15.5, 1.6);
    this.group.add(new THREE.HemisphereLight("#ffe6cc", "#4a3426", 0.42), this.key, this.key.target, this.fill, this.fill.target, this.moon, this.moon.target, ...this.neonLights, this.glow, this.candle);

    // Staub im Lichtkegel
    const n = 420;
    const at = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) at.set([-8 + Math.random() * 40, Math.random() * 24, 2 + Math.random() * 26], i * 3);
    const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(at, 3));
    const dot = document.createElement("canvas");
    dot.width = dot.height = 32;
    const g = dot.getContext("2d")!;
    const s = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    s.addColorStop(0, "#fff");
    s.addColorStop(1, "transparent");
    g.fillStyle = s;
    g.fillRect(0, 0, 32, 32);
    this.dust = new THREE.Points(geo, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(dot), color: "#ffcf96", size: 0.075, transparent: true, opacity: 0.34, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.group.add(this.dust);
  }

  /** Lädt die gescannten Möbel nach. Das Zimmer steht schon vorher. */
  async furnish(onLoaded: () => void) {
    const put = async (name: string, parent: THREE.Object3D, x: number, y: number, z: number, turn = 0, scale = 1) => {
      try {
        const p = await prop(name, scale);
        p.position.set(x, y, z);
        p.rotation.y = turn;
        parent.add(p);
        onLoaded();
        return p;
      } catch (e) {
        console.warn(`${name} fehlt`, e); // Das Zimmer bleibt auch ohne dieses Stück benutzbar.
      }
    };
    const room = this.group, table = FLOOR + 0.09;
    await Promise.all([
      put("CoffeeTable_01", room, 13, table, 13.4, 0.05),
      put("portable_cassette_player", room, 9.4, table + 5.1, 15, 0.6, 1),
      put("ClassicConsole_01", room, 34, FLOOR, 1, 0),
      put("brass_candleholders", room, 34, FLOOR + 9.35, 0.8, 0, 0.8).then((c) => c?.add(...this.flames)),
      put("vintage_suitcase", room, 34.2, FLOOR, 1.4, 0.12, 0.62),
      put("Ottoman_01", room, 31, FLOOR + 0.1, 13.5, -0.5),
      put("vintage_telephone_wall_clock", room, 34, 14.4, BACK + 1.0, 0, 1),
      put("boombox", this.onShelf, -2.6, 0, 0.2, 0.12),
      put("marble_bust_01", this.onShelf, 4.3, 0, 0, -0.3),
      put("round_spectacles", this.onShelf, 4.0, 3.02, 1.05, -0.3, 1.02),
      put("wooden_crate_01", this.leftSide, -4.4, FLOOR, 1.4, 0.1),
      put("Television_01", this.leftSide, -4.4, FLOOR + 3.44, 1.2, 0.14),
    ]);
  }

  setPosters(tracks: Track[]) {
    const seen = new Set<string>();
    const pick = tracks.filter((t) => !seen.has(t.albumId ?? t.id) && seen.add(t.albumId ?? t.id));
    this.posters.forEach((p, i) => {
      const t = pick[Math.floor((i * pick.length) / this.posters.length)];
      if (!t) return;
      p.material.map = coverTexture(t, "large", true);
      p.material.needsUpdate = true;
    });
  }

  /** x-Position des letzten Regals */
  setLeft(x: number) {
    this.leftSide.children[0].position.x = x - 20;
    for (const c of this.leftSide.children.slice(1)) c.position.x = x - 12.6;
    this.leftEdge = x;
  }
  private leftEdge = 0;
  /** Nachgeladene Möbel auf der linken Seite an ihren Platz rücken */
  settle() {
    this.setLeft(this.leftEdge);
  }

  followKey(x: number, y: number) {
    this.key.position.x = x - 3;
    this.key.target.position.set(x + 1, y, 0);
  }

  /** Helligkeit der Lampen, 0.12 bis 1 */
  get brightness() {
    return 0.12 + 0.88 * this.dim;
  }

  /** Für die Aufnahme der Spiegelungen: kein Staub, und das nahe Neon soll nicht alles rot färben. */
  pose(on: boolean) {
    this.dust.visible = !on;
    if (!on) return;
    this.neonSign.glass.emissiveIntensity = 0.9;
    for (const l of this.neonLights) l.intensity = 3;
  }

  update(dt: number, time: number) {
    this.dim = THREE.MathUtils.damp(this.dim, this.dimTarget, 1.2, dt);
    const d = this.brightness;
    for (const [m, full] of this.lit) m.lightMapIntensity = full * d;
    // Neon: ruhig, mit seltenen Aussetzern
    const drop = Math.sin(time * 0.37) > 0.985 ? (Math.sin(time * 61) > 0 ? 0.35 : 1) : 1;
    const hum = drop * (0.97 + 0.03 * Math.sin(time * 47));
    this.neonSign.glass.emissiveIntensity = 3.2 * hum;
    this.neonSign.bolt.emissiveIntensity = 2.8 * (0.98 + 0.02 * Math.sin(time * 31));
    for (const l of this.neonLights) l.intensity = 16 * hum * (0.4 + 0.6 * d);
    this.glow.intensity = 26 * d;
    this.lamp.wire.emissiveIntensity = 9 * d;
    this.candle.intensity = 60 * (0.82 + 0.12 * Math.sin(time * 9.1) * Math.sin(time * 5.3) + 0.06 * Math.sin(time * 23));
    this.key.intensity = 1900 * d;
    this.fill.intensity = 2400 * d;
    this.flames.forEach((f, i) => {
      const w = Math.sin(time * 7.3 + i * 2.1) * Math.sin(time * 3.1 + i);
      f.scale.y = 0.056 * (1 + 0.14 * w);
      f.material.rotation = 0.05 * Math.sin(time * 2.3 + i * 1.7);
    });
    const p = this.dust.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      p.setY(i, (p.getY(i) + 24 - dt * (0.05 + (i % 7) * 0.02)) % 24);
      p.setX(i, p.getX(i) + Math.sin(time * 0.3 + i) * dt * 0.12);
    }
    p.needsUpdate = true;
  }
}
