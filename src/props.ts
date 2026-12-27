import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { METER, photoMaterial, roundBox } from "./assets";
import { seeded } from "./library";

const FONT = '"Archivo Variable", "Arial Narrow", sans-serif';

export function paint(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, color = true) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export const shadow = <T extends THREE.Object3D>(o: T) => {
  o.traverse((m) => (m.castShadow = m.receiveShadow = true));
  return o;
};

export function part(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

/** Fasst Teile aus demselben Material zusammen, damit die Grafikkarte viel weniger Einzelteile zeichnet. */
export function merge(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const back = root.matrixWorld.clone().invert();
  const by = new Map<THREE.Material, THREE.Mesh[]>();
  root.traverse((o) => {
    if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && !Array.isArray(o.material)) by.set(o.material, [...(by.get(o.material) ?? []), o]);
  });
  for (const [material, meshes] of by) {
    if (meshes.length < 2) continue;
    const geometry = mergeGeometries(meshes.map((m) => {
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(name)) g.deleteAttribute(name);
      return g.applyMatrix4(m.matrixWorld).applyMatrix4(back);
    }));
    for (const m of meshes) m.removeFromParent();
    const all = part(root, geometry, material);
    all.castShadow = all.receiveShadow = true;
  }
}

// ---- Orientteppich ----

type Rug = { field: string; border: string; light: string; gold: string; deep: string };
export const RUGS: Record<"rot" | "blau", Rug> = {
  rot: { field: "#6d1416", border: "#141b33", light: "#cdb58a", gold: "#a8702b", deep: "#350a0d" },
  blau: { field: "#1b2742", border: "#5c1517", light: "#c4b08c", gold: "#9a6a30", deep: "#0c1222" },
};

/** Gemalt wird ein Viertel, gespiegelt entsteht das ganze Muster. */
export function rug(width: number, depth: number, c: Rug, seed: string) {
  const W = 1024, H = Math.round((W * depth) / width);
  const rnd = seeded(seed);
  const quarter = document.createElement("canvas");
  quarter.width = W;
  quarter.height = H;
  const g = quarter.getContext("2d")!;
  const flower = (x: number, y: number, r: number, a: string, b: string, petals = 8) => {
    for (let k = 0; k < 3; k++) {
      g.fillStyle = [c.deep, a, b][k];
      for (let i = 0; i < petals; i++) {
        const t = (i / petals) * Math.PI * 2 + k * 0.2, q = r * [0.72, 0.62, 0.36][k];
        g.beginPath();
        g.ellipse(x + Math.cos(t) * q, y + Math.sin(t) * q, r * [0.42, 0.34, 0.17][k], r * [0.26, 0.2, 0.1][k], t, 0, 7);
        g.fill();
      }
    }
    g.fillStyle = c.light;
    g.beginPath();
    g.arc(x, y, r * 0.17, 0, 7);
    g.fill();
  };
  const vine = (points: [number, number][], color: string, w: number) => {
    g.strokeStyle = color;
    g.lineWidth = w;
    g.beginPath();
    points.forEach(([x, y], i) => (i ? g.quadraticCurveTo(points[i - 1][0], y, x, y) : g.moveTo(x, y)));
    g.stroke();
  };
  g.fillStyle = c.field;
  g.fillRect(0, 0, W, H);
  // Feld: Ranken und Blüten in versetzten Reihen
  for (let r = 0; r < 9; r++)
    for (let q = 0; q < 10; q++) {
      const x = 215 + q * 92 + (r % 2) * 46, y = 215 + r * 82;
      if (x > W || y > H) continue;
      vine([[x - 46, y + 20], [x - 10, y - 22], [x + 40, y + 16]], q % 2 ? c.gold : c.deep, 4);
      const kind = (q + r * 2) % 3;
      flower(x, y, [25, 17, 20][kind], [c.light, c.gold, c.border][kind], [c.border, c.deep, c.light][kind], [8, 6, 10][kind]);
      g.fillStyle = c.gold;
      for (const s of [-1, 1]) {
        g.beginPath();
        g.ellipse(x + s * 34, y + s * 26, 12, 4.5, s * 0.8, 0, 7);
        g.fill();
      }
    }
  // Mittelmedaillon, gestaffelt
  for (const [k, f] of [[1, c.deep], [0.95, c.border], [0.8, c.gold], [0.77, c.field], [0.5, c.light], [0.47, c.border], [0.26, c.gold]] as [number, string][]) {
    g.fillStyle = f;
    g.beginPath();
    const n = 64;
    for (let i = 0; i <= n; i++) {
      const t = Math.PI + (i / n) * Math.PI * 0.5;
      const lobe = 1 + 0.07 * Math.abs(Math.sin(t * 8));
      g.lineTo(W + Math.cos(t) * 430 * k * lobe, H + Math.sin(t) * 330 * k * lobe);
    }
    g.lineTo(W, H);
    g.fill();
  }
  for (let i = 0; i <= 5; i++) {
    const t = Math.PI + (i / 5) * Math.PI * 0.5;
    flower(W + Math.cos(t) * 375, H + Math.sin(t) * 290, 25, c.light, c.field);
    flower(W + Math.cos(t) * 270, H + Math.sin(t) * 208, 21, c.gold, c.border, 6);
  }
  flower(W, H, 78, c.light, c.field, 12);
  // Eckstücke
  for (const [k, f] of [[1, c.deep], [0.96, c.border], [0.6, c.gold], [0.56, c.deep]] as [number, string][]) {
    g.fillStyle = f;
    g.beginPath();
    g.moveTo(170, 170);
    for (let i = 0; i <= 40; i++) {
      const t = (i / 40) * Math.PI * 0.5, lobe = 1 + 0.08 * Math.abs(Math.sin(t * 8));
      g.lineTo(170 + Math.cos(t) * 270 * k * lobe, 170 + Math.sin(t) * 220 * k * lobe);
    }
    g.fill();
  }
  for (const [x, y] of [[240, 235], [340, 215], [220, 310]]) flower(x, y, 25, c.light, c.gold);
  // Bordüren
  const band = (a: number, b: number, f: string) => {
    g.fillStyle = f;
    g.fillRect(a, a, W, b - a);
    g.fillRect(a, a, b - a, H);
  };
  band(0, 12, c.deep);
  band(12, 40, c.gold);
  band(40, 46, c.deep);
  band(46, 140, c.border);
  band(140, 146, c.light);
  band(146, 166, c.field);
  band(166, 172, c.deep);
  const along = (n: number, f: (i: number, s: number) => void) => {
    for (let i = 0; i < n; i++) f(i, 93 + i * 74);
  };
  along(14, (i, s) => {
    const [a, b] = i % 2 ? [c.light, c.field] : [c.gold, c.light];
    if (s < W) flower(s, 93, i % 2 ? 30 : 23, a, b), vine([[s + 20, 93], [s + 37, 70], [s + 54, 93]], c.gold, 4);
    if (s < H) flower(93, s, i % 2 ? 30 : 23, a, b), vine([[93, s + 20], [70, s + 37], [93, s + 54]], c.gold, 4);
  });
  g.fillStyle = c.light;
  for (let i = 0; i < 70; i++) {
    for (const [o, r] of [[26, 5], [156, 4]]) {
      g.beginPath();
      g.arc(o + i * 18, o, r, 0, 7);
      g.arc(o, o + i * 18, r, 0, 7);
      g.fill();
    }
  }

  const full = paint(W * 2, H * 2, (f) => {
    for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      f.setTransform(sx, 0, 0, sy, sx < 0 ? W * 2 : 0, sy < 0 ? H * 2 : 0);
      f.drawImage(quarter, 0, 0);
    }
    f.setTransform(1, 0, 0, 1, 0, 0);
    // Abgetretene Stellen und Farbschwankungen der Wolle (Abrasch)
    for (let i = 0; i < 26; i++) {
      const x = rnd() * W * 2, y = rnd() * H * 2, r = 120 + rnd() * 380;
      const s = f.createRadialGradient(x, y, 0, x, y, r);
      const tone = rnd() > 0.45 ? "120,95,70" : "10,6,4";
      s.addColorStop(0, `rgba(${tone},${0.1 + rnd() * 0.16})`);
      s.addColorStop(1, `rgba(${tone},0)`);
      f.fillStyle = s;
      f.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let y = 0; y < H * 2; y += 3) {
      f.fillStyle = `rgba(${rnd() > 0.5 ? "255,220,180" : "0,0,0"},${rnd() * 0.07})`;
      f.fillRect(0, y, W * 2, 3);
    }
    const d = f.getImageData(0, 0, W * 2, H * 2);
    for (let i = 0; i < d.data.length; i += 4) {
      const v = 0.78 + rnd() * 0.36;
      for (let k = 0; k < 3; k++) d.data[i + k] *= v;
    }
    f.putImageData(d, 0, 0);
  });
  // Knoten als feines Relief
  const knots = paint(256, 256, (f) => {
    const d = f.createImageData(256, 256);
    for (let i = 0; i < 65536; i++) {
      const x = i % 256, y = i >> 8;
      const v = 120 + 70 * Math.sin((x * Math.PI) / 4) * Math.sin((y * Math.PI) / 4) + rnd() * 60;
      d.data.set([v, v, v, 255], i * 4);
    }
    f.putImageData(d, 0, 0);
  }, false);
  knots.wrapS = knots.wrapT = THREE.RepeatWrapping;
  knots.repeat.set(width, depth);

  const group = new THREE.Group();
  const material = new THREE.MeshPhysicalMaterial({ map: full, bumpMap: knots, bumpScale: 2.5, roughness: 1, sheen: 0.35, sheenRoughness: 0.6, sheenColor: new THREE.Color(c.light) });
  // Leicht wellig, damit er nicht wie aufgeklebt wirkt
  const plane = new THREE.PlaneGeometry(width, depth, 90, 60).rotateX(-Math.PI / 2);
  const p = plane.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setY(i, 0.09 + 0.035 * Math.sin(x * 0.7 + Math.sin(z * 0.5) * 2) * Math.sin(z * 0.45 + 1));
  }
  plane.computeVertexNormals();
  part(group, plane, material).receiveShadow = true;
  part(group, new THREE.BoxGeometry(width, 0.07, depth), new THREE.MeshStandardMaterial({ color: c.deep, roughness: 1 }), 0, 0.02, 0).castShadow = true;
  // Fransen an den kurzen Seiten
  const count = Math.round(depth * 9);
  const fringe = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.018, 0.012, 0.8, 5).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: c.light, roughness: 1 }), count * 2);
  const o = new THREE.Object3D();
  for (let i = 0; i < count * 2; i++) {
    const s = i % 2 ? 1 : -1;
    o.position.set(s * (width / 2 + 0.34), 0.03, ((Math.floor(i / 2) + rnd() * 0.7) / count - 0.5) * depth);
    o.rotation.y = (rnd() - 0.5) * 0.9;
    o.scale.x = 0.7 + rnd() * 0.5;
    o.updateMatrix();
    fringe.setMatrixAt(i, o.matrix);
  }
  fringe.receiveShadow = true;
  group.add(fringe);
  return group;
}

// ---- Röhrenverstärker mit Box ----

export function amplifier() {
  const g = new THREE.Group();
  const tolex = photoMaterial("leather", [2, 2], { color: "#2b2b2d", roughness: 0.75 });
  tolex.map = null;
  const gold = new THREE.MeshStandardMaterial({ color: "#a8894a", metalness: 0.9, roughness: 0.4 });
  const black = new THREE.MeshStandardMaterial({ color: "#090909", roughness: 0.6 });
  const cloth = paint(256, 256, (c) => {
    c.fillStyle = "#16120e";
    c.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 64; x++) {
        const v = (x + y) % 2 ? 58 : 30;
        c.fillStyle = `rgb(${v + 30},${v + 24},${v + 8})`;
        c.fillRect(x * 4, y * 4 + ((x % 2) * 1), 3, 3);
      }
  });
  cloth.wrapS = cloth.wrapT = THREE.RepeatWrapping;
  cloth.repeat.set(7, 7);
  const grill = new THREE.MeshStandardMaterial({ map: cloth, bumpMap: cloth, bumpScale: 3, roughness: 0.95 });

  const box = (w: number, h: number, d: number, y: number) => {
    const s = new THREE.Shape();
    const r = 0.02;
    s.moveTo(-w / 2 + r, 0).lineTo(w / 2 - r, 0).quadraticCurveTo(w / 2, 0, w / 2, r).lineTo(w / 2, h - r).quadraticCurveTo(w / 2, h, w / 2 - r, h).lineTo(-w / 2 + r, h).quadraticCurveTo(-w / 2, h, -w / 2, h - r).lineTo(-w / 2, r).quadraticCurveTo(-w / 2, 0, -w / 2 + r, 0);
    const geo = new THREE.ExtrudeGeometry(s, { depth: d, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 3 });
    part(g, geo, tolex, 0, y, -d / 2);
  };
  box(0.74, 0.72, 0.34, 0.03);
  part(g, new THREE.BoxGeometry(0.69, 0.665, 0.01), gold, 0, 0.39, 0.176);
  part(g, new THREE.BoxGeometry(0.675, 0.65, 0.016), grill, 0, 0.39, 0.177);
  box(0.72, 0.25, 0.26, 0.775);
  part(g, new THREE.BoxGeometry(0.67, 0.115, 0.008), tolex, 0, 0.94, 0.136);
  const panel = paint(1024, 112, (c) => {
    const m = c.createLinearGradient(0, 0, 0, 112);
    m.addColorStop(0, "#c9a95e");
    m.addColorStop(0.5, "#a98742");
    m.addColorStop(1, "#8a6b30");
    c.fillStyle = m;
    c.fillRect(0, 0, 1024, 112);
    c.fillStyle = "#1a1208";
    c.font = `600 17px ${FONT}`;
    c.textAlign = "center";
    ["EIN", "HÖHEN", "MITTEN", "BASS", "HALL", "GAIN", "LAUTER"].forEach((t, i) => c.fillText(t, 170 + i * 115, 104));
  });
  part(g, new THREE.BoxGeometry(0.67, 0.075, 0.012), new THREE.MeshStandardMaterial({ map: panel, metalness: 0.75, roughness: 0.35 }), 0, 0.835, 0.136);
  for (let i = 0; i < 7; i++) {
    part(g, new THREE.CylinderGeometry(0.013, 0.016, 0.022, 24).rotateX(Math.PI / 2), black, (170 + i * 115 - 512) * (0.67 / 1024), 0.845, 0.15);
  }
  const jewel = new THREE.MeshStandardMaterial({ color: "#500", emissive: "#ff2008", emissiveIntensity: 4 });
  part(g, new THREE.SphereGeometry(0.009, 16, 12), jewel, -0.295, 0.838, 0.145);
  const sign = paint(512, 128, (c) => {
    c.clearRect(0, 0, 512, 128);
    c.fillStyle = "#e8dcc0";
    c.font = `italic 800 96px ${FONT}`;
    c.textAlign = "center";
    c.fillText("Donner", 256, 96);
  });
  part(g, new THREE.PlaneGeometry(0.2, 0.05), new THREE.MeshStandardMaterial({ map: sign, transparent: true, roughness: 0.4, metalness: 0.4 }), 0, 0.945, 0.1415);
  part(g, new THREE.TorusGeometry(0.09, 0.012, 10, 24, Math.PI).scale(1, 0.32, 1), black, 0, 1.035, 0);
  for (const x of [-0.33, 0.33]) for (const z of [-0.13, 0.13]) part(g, new THREE.CylinderGeometry(0.022, 0.022, 0.03, 16), black, x, 0.015, z);
  merge(g);
  g.scale.setScalar(METER);
  return shadow(g);
}

// ---- Neonschrift ----

/** Glasröhren aus Linienzügen. `intensity` lässt sie flackern. */
export function neon() {
  const letters: [number, number][][][] = [
    [[[0, 1], [0, 0], [0.55, 0]]], // L
    [[[0, 0], [0.34, 1], [0.68, 0]], [[0.13, 0.36], [0.55, 0.36]]], // A
    [[[0, 1], [0, 0.28], [0.08, 0.07], [0.3, 0], [0.52, 0.07], [0.6, 0.28], [0.6, 1]]], // U
    [[[0, 1], [0.66, 1]], [[0.33, 1], [0.33, 0]]], // T
  ];
  const glass = new THREE.MeshStandardMaterial({ color: "#ff8a70", emissive: "#ff4a2c", emissiveIntensity: 5, roughness: 0.3 });
  const metal = new THREE.MeshStandardMaterial({ color: "#161414", roughness: 0.5, metalness: 0.6 });
  const g = new THREE.Group();
  const H = 2.5;
  let x = 0;
  const tube = (pts: [number, number][], m: THREE.Material, r: number) => {
    const path = new THREE.CurvePath<THREE.Vector3>();
    const v = pts.map(([a, b]) => new THREE.Vector3(x + a * H, b * H, 0));
    for (let i = 1; i < v.length; i++) path.add(new THREE.LineCurve3(v[i - 1], v[i]));
    part(g, new THREE.TubeGeometry(path, v.length * 14, r, 10), m);
    for (const p of v) part(g, new THREE.SphereGeometry(r, 12, 10), m, p.x, p.y);
    for (const p of [v[0], v.at(-1)!]) part(g, new THREE.CylinderGeometry(0.05, 0.05, 0.4, 8).rotateX(Math.PI / 2), metal, p.x, p.y, -0.2);
  };
  for (const strokes of letters) {
    for (const s of strokes) tube(s, glass, 0.085);
    x += (Math.max(...strokes.flat().map((p) => p[0])) + 0.24) * H;
  }
  const bolt = new THREE.MeshStandardMaterial({ color: "#ffd9a0", emissive: "#ff9a2c", emissiveIntensity: 4, roughness: 0.3 });
  tube([[0.36, 1.18], [0.02, 0.48], [0.3, 0.52], [0.1, -0.2], [0.56, 0.66], [0.27, 0.62], [0.36, 1.18]], bolt, 0.075);
  x += 0.56 * H;
  g.position.x = -x / 2;
  const whole = new THREE.Group();
  whole.add(g);
  return { group: whole, glass, bolt };
}

// ---- Receiver mit VU-Metern und Lautstärkeknopf ----

export class Receiver {
  readonly group = new THREE.Group();
  readonly knob: THREE.Mesh;
  private needles: THREE.Mesh[] = [];
  private lit: THREE.MeshStandardMaterial;
  private level = [0, 0];

  constructor(wood: THREE.Material) {
    const g = this.group;
    const W = 3.4, H = 1.35, D = 3;
    const front = paint(1024, 400, (c) => {
      c.fillStyle = "#a9a69f";
      c.fillRect(0, 0, 1024, 400);
      const rnd = seeded("stahl");
      for (let i = 0; i < 900; i++) {
        c.fillStyle = `rgba(${rnd() > 0.5 ? "255,255,255" : "30,28,25"},${rnd() * 0.1})`;
        c.fillRect(0, rnd() * 400, 1024, 1);
      }
      c.fillStyle = "#26231f";
      c.font = `500 20px ${FONT}`;
      c.textAlign = "center";
      c.fillText("LAUTSTÄRKE", 840, 372);
      c.fillText("BASS", 170, 372);
      c.fillText("HÖHEN", 330, 372);
      c.fillText("PHONO", 490, 372);
      c.fillText("LEISE", 730, 340);
      c.fillText("LAUT", 950, 340);
    });
    const steel = new THREE.MeshStandardMaterial({ map: front, metalness: 0.85, roughness: 0.38 });
    const chrome = new THREE.MeshStandardMaterial({ color: "#d9d6cf", metalness: 1, roughness: 0.25 });
    part(g, roundBox(W + 0.2, H + 0.1, D, 0.06), wood, 0, H / 2 + 0.12, 0);
    part(g, new THREE.BoxGeometry(W, H, 0.08), steel, 0, H / 2 + 0.12, D / 2 + 0.03);
    const dial = paint(512, 256, (c) => {
      const s = c.createRadialGradient(256, 250, 10, 256, 200, 330);
      s.addColorStop(0, "#fff0c4");
      s.addColorStop(1, "#d98a35");
      c.fillStyle = s;
      c.fillRect(0, 0, 512, 256);
      c.lineWidth = 5;
      for (let i = 0; i <= 10; i++) {
        const a = -2.35 + i * 0.156;
        c.strokeStyle = i > 7 ? "#b01808" : "#241508";
        c.beginPath();
        c.moveTo(256 + Math.cos(a) * 175, 270 + Math.sin(a) * 175);
        c.lineTo(256 + Math.cos(a) * 205, 270 + Math.sin(a) * 205);
        c.stroke();
      }
      c.fillStyle = "#241508";
      c.font = `700 34px ${FONT}`;
      c.textAlign = "center";
      c.fillText("VU", 256, 175);
    });
    this.lit = new THREE.MeshStandardMaterial({ map: dial, emissiveMap: dial, emissive: "#ffffff", emissiveIntensity: 0.1, roughness: 0.5 });
    const ink = new THREE.MeshStandardMaterial({ color: "#120a06" });
    for (const x of [-1.05, 0.02]) {
      part(g, new THREE.BoxGeometry(0.98, 0.56, 0.06), ink, x, 1.0, D / 2 + 0.06);
      part(g, new THREE.PlaneGeometry(0.9, 0.48), this.lit, x, 1.0, D / 2 + 0.094);
      const n = part(g, new THREE.BoxGeometry(0.014, 0.36, 0.006).translate(0, 0.18, 0), ink, x, 0.78, D / 2 + 0.1);
      n.rotation.z = 0.75;
      this.needles.push(n);
    }
    const knob = (r: number, x: number, y: number) => {
      const m = part(g, new THREE.CylinderGeometry(r, r * 1.06, 0.26, 48).rotateX(Math.PI / 2), chrome, x, y, D / 2 + 0.18);
      part(m, new THREE.BoxGeometry(0.03, r * 0.6, 0.02), ink, 0, r * 0.6, 0.13);
      return m;
    };
    for (const x of [-1.14, -0.6, -0.07]) knob(0.12, x, 0.42);
    this.knob = knob(0.33, 1.09, 0.78);
    this.knob.name = "lautstaerke";
    for (const x of [-1.4, 1.4]) for (const z of [-1.2, 1.2]) part(g, new THREE.CylinderGeometry(0.14, 0.14, 0.1, 16), ink, x, 0.05, z);
    shadow(g);
  }

  /** Die Zeiger tanzen zum Takt einer erfundenen Lautstärke, denn den echten Ton bekommt die App nicht. */
  update(dt: number, time: number, playing: boolean, volume: number) {
    this.lit.emissiveIntensity = THREE.MathUtils.damp(this.lit.emissiveIntensity, playing ? 1.1 : 0.12, 5, dt);
    this.knob.rotation.z = THREE.MathUtils.damp(this.knob.rotation.z, 2.3 - volume * 4.6, 10, dt);
    this.needles.forEach((n, i) => {
      const beat = Math.max(0, 1 - ((time * 2.05 + i * 0.03) % 1) * 1.7);
      const song = 0.35 + 0.3 * beat + 0.16 * Math.sin(time * 5.3 + i) * Math.sin(time * 1.7 + i * 2) + 0.1 * Math.sin(time * 13 + i * 4);
      const want = playing ? song * (0.45 + volume * 0.75) : 0;
      this.level[i] = THREE.MathUtils.damp(this.level[i], want, want > this.level[i] ? 16 : 6, dt);
      n.rotation.z = 0.75 - Math.min(1, this.level[i]) * 1.5;
    });
  }
}

// ---- Kerzenflammen ----

/** Spitzen der Kerzen im Leuchter-Modell, in Metern */
const WICKS = [[0.329, 0.835, 0.006], [0.243, 0.758, 0.145], [0.408, 0.756, 0.157], [0.232, 0.756, -0.141], [0.417, 0.756, -0.153], [0.5, 0.751, 0.006], [0.157, 0.751, 0.006], [-0.074, 0.401, 0.004], [-0.18, 0.383, 0.004], [0.033, 0.383, 0.004], [-0.474, 0.366, 0.004]];

export function flames() {
  const map = paint(64, 128, (c) => {
    c.filter = "blur(4px)";
    const layer = (w: number, h: number, color: string) => {
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(32, 118 - h);
      c.bezierCurveTo(32 + w * 0.5, 118 - h * 0.6, 32 + w, 118 - h * 0.35, 32 + w * 0.6, 114);
      c.quadraticCurveTo(32, 124, 32 - w * 0.6, 114);
      c.bezierCurveTo(32 - w, 118 - h * 0.35, 32 - w * 0.5, 118 - h * 0.6, 32, 118 - h);
      c.fill();
    };
    layer(19, 104, "#a33a06");
    layer(14, 84, "#ff9a30");
    layer(9, 58, "#fff0c0");
  });
  return WICKS.map(([x, y, z]) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: new THREE.Color(3, 2.6, 2.2), blending: THREE.AdditiveBlending, depthWrite: false }));
    s.center.set(0.5, 0.1);
    s.position.set(x, y, z);
    s.scale.set(0.028, 0.056, 1);
    return s;
  });
}

// ---- Licht durch eine Jalousie ----

export const blinds = () =>
  paint(512, 512, (c) => {
    c.fillStyle = "#000";
    c.fillRect(0, 0, 512, 512);
    c.filter = "blur(3px)";
    for (let i = 0; i < 13; i++) {
      c.fillStyle = "#fff";
      c.fillRect(90, 60 + i * 30, 158, 17);
      c.fillRect(264, 60 + i * 30, 158, 17);
    }
  });
