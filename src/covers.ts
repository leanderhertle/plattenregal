import * as THREE from "three";
import { seeded, type Track } from "./library";

const SIZE = 384;
const FONT = '"Archivo Variable", "Arial Narrow", sans-serif';
const PALETTES = [
  ["#e4572e", "#f6d8ae", "#29335c", "#f3a712"],
  ["#0f4c5c", "#fb8b24", "#f4ead5", "#9a031e"],
  ["#f2b5a7", "#5f2a41", "#f7efe5", "#d1495b"],
  ["#1d1e2c", "#e9d8a6", "#ca6702", "#94d2bd"],
  ["#d9e5d6", "#2f5d50", "#eb5e28", "#f6c667"],
  ["#3d348b", "#f7b801", "#f35b04", "#e6e1f4"],
  ["#eae2b7", "#d62828", "#003049", "#fcbf49"],
  ["#264653", "#e9c46a", "#e76f51", "#f1faee"],
  ["#b8d8e3", "#1b3a4b", "#f25f5c", "#fff3d6"],
  ["#5b2333", "#f7a9a8", "#f7f4f3", "#ba324f"],
];

const palette = (t: Track) => PALETTES[Math.floor(seeded(t.id)() * PALETTES.length)];

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return { c, g: c.getContext("2d")! };
}

function texture(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const contrast = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const l = 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255);
  return l > 140 ? "#1b1613" : "#fdf6e9";
};

function drawDemoCover(track: Track): HTMLCanvasElement {
  const { c, g } = canvas(SIZE, SIZE);
  const rnd = seeded(track.id + "bild");
  const [bg, a, b, d] = palette(track);
  const S = SIZE;
  g.fillStyle = bg;
  g.fillRect(0, 0, S, S);
  const disc = (x: number, y: number, r: number, f: string) => {
    g.fillStyle = f;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fill();
  };

  switch (Math.floor(rnd() * 7)) {
    case 0: { // Strahlen
      const n = 12 + Math.floor(rnd() * 8);
      for (let i = 0; i < n; i++) {
        g.fillStyle = [a, b][i % 2];
        g.beginPath();
        g.moveTo(S / 2, S * 0.7);
        g.arc(S / 2, S * 0.7, S, Math.PI + (i * Math.PI) / n, Math.PI + ((i + 0.55) * Math.PI) / n);
        g.fill();
      }
      disc(S / 2, S * 0.7, S * 0.2, d);
      g.fillStyle = bg;
      g.fillRect(0, S * 0.7, S, S);
      break;
    }
    case 1: // Bögen
      [a, b, d, bg, a].forEach((f, i) => disc(S * 0.15, S * 0.95, S * (0.92 - i * 0.17), f));
      break;
    case 2: { // Kacheln
      const n = 4, q = S / n;
      for (let i = 0; i < n * n; i++) {
        const x = (i % n) * q, y = Math.floor(i / n) * q;
        g.fillStyle = [a, b, d, bg][Math.floor(rnd() * 4)];
        g.fillRect(x, y, q + 1, q + 1);
        g.fillStyle = [a, b, d][Math.floor(rnd() * 3)];
        const k = Math.floor(rnd() * 4);
        g.beginPath();
        g.moveTo(x + (k % 2) * q, y + (k > 1 ? q : 0));
        g.arc(x + (k % 2) * q, y + (k > 1 ? q : 0), q, [0, 0.5, 1.5, 1][k] * Math.PI, [0.5, 1, 2, 1.5][k] * Math.PI);
        g.fill();
      }
      break;
    }
    case 3: // Wellen
      disc(S * (0.3 + rnd() * 0.4), S * 0.32, S * 0.17, d);
      for (let i = 0; i < 6; i++) {
        g.fillStyle = [a, b][i % 2];
        g.beginPath();
        g.moveTo(0, S);
        for (let x = 0; x <= S; x += 6) g.lineTo(x, S * (0.45 + i * 0.1) + Math.sin(x / 38 + i * 1.7) * S * 0.035);
        g.lineTo(S, S);
        g.fill();
      }
      break;
    case 4: // Punkte
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++) disc((x + 0.5) * (S / 8), (y + 0.5) * (S / 8), S * 0.055 * (0.25 + (x + y) / 14), (x * y) % 5 ? a : d);
      break;
    case 5: // Berge
      disc(S * 0.68, S * 0.3, S * 0.13, d);
      [a, b].forEach((f, i) => {
        g.fillStyle = f;
        g.beginPath();
        g.moveTo(-20, S);
        g.lineTo(S * (0.3 + i * 0.4), S * (0.38 + i * 0.15));
        g.lineTo(S * (0.95 + i * 0.4), S);
        g.fill();
        g.fill();
      });
      break;
    default: // schräge Streifen
      g.save();
      g.translate(S / 2, S / 2);
      g.rotate(-0.6);
      [a, b, d].forEach((f, i) => {
        g.fillStyle = f;
        g.fillRect(-S, -S * 0.3 + i * S * 0.2, S * 2, S * 0.2);
      });
      g.restore();
  }

  // Titelzeile auf ruhiger Fläche
  g.fillStyle = bg;
  g.fillRect(0, 0, S, S * 0.17);
  g.fillStyle = contrast(bg);
  g.textBaseline = "alphabetic";
  let px = S * 0.085;
  do g.font = `750 ${px--}px ${FONT}`;
  while (g.measureText(track.title).width > S * 0.9 && px > 12);
  g.fillText(track.title, S * 0.05, S * 0.09);
  g.font = `450 ${S * 0.044}px ${FONT}`;
  g.fillText(track.artist, S * 0.05, S * 0.145);
  wear(g, S, track.id);
  return c;
}

type Colors = { bg: string; accent: string };
const colors = new Map<string, Colors>();
const waiting = new Map<string, ((c: Colors) => void)[]>();
const demoColors = (t: Track): Colors => ({ bg: palette(t)[0], accent: palette(t)[1] });
const keyOf = (t: Track) => t.coverSmall ?? t.cover ?? t.id;

function load(src: string) {
  const img = new Image();
  img.crossOrigin = "anonymous"; // Nur so darf die Grafikkarte das Bild benutzen.
  img.src = src;
  return img.decode().then(() => img);
}

/** Grundton und kräftigste Farbe eines Covers, für den Plattenrücken und das Licht. */
export function coverColors(track: Track, use: (c: Colors) => void) {
  const src = track.coverSmall ?? track.cover;
  if (!src) return use(demoColors(track));
  const known = colors.get(src);
  if (known) return use(known);
  const queue = waiting.get(src);
  if (queue) return void queue.push(use);
  waiting.set(src, [use]);
  load(src)
    .then((img) => {
      const { g } = canvas(8, 8);
      g.drawImage(img, 0, 0, 8, 8);
      const d = g.getImageData(0, 0, 8, 8).data;
      // Der linke Rand gibt den Rücken, wie bei einer echten Hülle.
      let r = 0, gr = 0, b = 0, best = -1, accent = "#888888";
      for (let i = 0; i < 64; i++) {
        const [x, y, z] = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]];
        if (i % 8 === 0) (r += x), (gr += y), (b += z);
        const hi = Math.max(x, y, z), score = (hi - Math.min(x, y, z)) * (hi > 60 ? 1 : 0.3);
        if (score > best) (best = score), (accent = hex(x, y, z));
      }
      return { bg: hex(r / 8, gr / 8, b / 8), accent };
    })
    .catch(() => demoColors(track))
    .then((c) => {
      colors.set(src, c);
      for (const f of waiting.get(src) ?? []) f(c);
      waiting.delete(src);
      changed();
    });
}

const hex = (...rgb: number[]) => "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

/** Hält die zuletzt gebrauchten Cover im Speicher und gibt alte wieder frei. */
const cache = new Map<string, THREE.Texture>();
const LIMIT = 90;
let changed = () => {};
export const onCoverLoaded = (f: () => void) => (changed = f);

export function coverTexture(track: Track, size: "normal" | "large" = "normal", keep = false): THREE.Texture {
  const src = size === "large" ? track.coverLarge ?? track.cover : track.cover;
  const key = src ?? track.id;
  let t = cache.get(key);
  if (t) {
    cache.delete(key);
  } else if (!src) {
    t = texture(drawDemoCover(track));
  } else {
    const S = size === "large" ? 640 : SIZE;
    const { c, g } = canvas(S, S);
    t = texture(c);
    const target = t;
    coverColors(track, ({ bg }) => {
      if (target.userData.done) return;
      g.fillStyle = bg;
      g.fillRect(0, 0, S, S);
      target.needsUpdate = true;
    });
    load(src)
      .then((img) => {
        target.userData.done = true;
        g.drawImage(img, 0, 0, S, S);
        wear(g, S, track.id);
        target.needsUpdate = true;
        changed();
      })
      .catch(() => cache.delete(key)); // beim nächsten Mal neu versuchen
  }
  if (keep) return t;
  cache.set(key, t);
  if (cache.size > LIMIT) {
    const [id, old] = cache.entries().next().value!;
    old.dispose(); // three.js lädt sie von selbst neu hoch, falls sie noch sichtbar ist
    cache.delete(id);
  }
  return t;
}

const SPINE_W = 24, SPINE_H = 512;

export class SpineTexture {
  private readonly g: CanvasRenderingContext2D;
  readonly map: THREE.CanvasTexture;
  private key = "";

  constructor() {
    const { c, g } = canvas(SPINE_W, SPINE_H);
    this.g = g;
    this.map = texture(c);
  }

  draw(track: Track) {
    const key = (this.key = keyOf(track) + track.id);
    this.paint(track, { bg: "#2a2523", accent: "#4a413c" });
    coverColors(track, (c) => key === this.key && this.paint(track, c));
  }

  private paint(track: Track, { bg, accent }: Colors) {
    const { g } = this;
    g.fillStyle = bg;
    g.fillRect(0, 0, SPINE_W, SPINE_H);
    // Abgegriffene Kanten oben und unten
    for (const [y, h] of [[0, 14], [SPINE_H - 14, 14]]) {
      g.fillStyle = "rgba(225,210,185,.13)";
      g.fillRect(0, y, SPINE_W, h);
    }
    g.fillStyle = accent;
    g.fillRect(0, SPINE_H - 40, SPINE_W, 16);
    g.save();
    g.translate(SPINE_W / 2, 24);
    g.rotate(Math.PI / 2);
    g.textBaseline = "middle";
    g.fillStyle = contrast(bg);
    g.font = `700 17px ${FONT}`;
    g.fillText(track.title, 0, 1, 260);
    const w = Math.min(260, g.measureText(track.title).width);
    g.font = `450 15px ${FONT}`;
    if (w < 380) g.fillText(track.artist, w + 14, 1, Math.max(60, SPINE_H - 92 - w));
    g.restore();
    this.map.needsUpdate = true;
  }
}

export function plateTexture(text: string, bg: string, ink: string) {
  const { c, g } = canvas(640, 84);
  g.fillStyle = bg;
  g.fillRect(0, 0, 640, 84);
  g.fillStyle = ink;
  g.strokeStyle = "rgba(0,0,0,.35)";
  g.lineWidth = 5;
  g.strokeRect(9, 9, 622, 66);
  g.font = `650 46px ${FONT}`;
  g.textBaseline = "middle";
  g.textAlign = "center";
  g.fillText(text, 320, 45, 580);
  return texture(c);
}

export function vinylTexture() {
  const { c, g } = canvas(1024, 1024);
  g.fillStyle = "#0c0c0e";
  g.fillRect(0, 0, 1024, 1024);
  const rnd = seeded("rille");
  for (let r = 190; r < 505; r += 2.2) {
    const v = 14 + rnd() * 20;
    g.strokeStyle = `rgb(${v},${v},${v + 2})`;
    g.lineWidth = 1.1;
    g.beginPath();
    g.arc(512, 512, r, 0, 7);
    g.stroke();
  }
  // Pausen zwischen den Songs und etwas Staub
  g.strokeStyle = "#060607";
  g.lineWidth = 3;
  for (const r of [262, 331, 398, 452]) {
    g.beginPath();
    g.arc(512, 512, r, 0, 7);
    g.stroke();
  }
  for (let i = 0; i < 260; i++) {
    const a = rnd() * 7, r = 190 + rnd() * 310;
    g.fillStyle = `rgba(190,180,165,${rnd() * 0.4})`;
    g.fillRect(512 + Math.cos(a) * r, 512 + Math.sin(a) * r, 1 + rnd() * 2, 1);
  }
  return texture(c);
}

/** Richtung von der Mitte nach außen, für jeden Punkt der Platte */
export function grooveDirection() {
  const S = 512;
  const { c, g } = canvas(S, S);
  const d = g.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const x = (i % S) - S / 2 + 0.5, y = S / 2 - Math.floor(i / S) - 0.5, l = Math.hypot(x, y);
    d.data.set([127.5 + (x / l) * 127, 127.5 + (y / l) * 127, 255, 255], i * 4);
  }
  g.putImageData(d, 0, 0);
  return new THREE.CanvasTexture(c);
}

/** Abrieb: helle Kanten, ein Hauch vom Abdruck der Platte, kleine Kratzer. */
const worn = [0, 1, 2].map((v) => {
  const S = 640;
  const { c, g } = canvas(S, S);
  const rnd = seeded(`abrieb${v}`);
  g.strokeStyle = "rgba(235,222,200,.09)";
  for (let i = 0; i < 46; i++) {
    const a = rnd() * 7;
    g.lineWidth = 1 + rnd() * 5;
    g.beginPath();
    g.arc(S / 2 + rnd() * 3, S / 2 + rnd() * 3, S * (0.462 + rnd() * 0.012), a, a + rnd() * 1.3);
    g.stroke();
  }
  for (let i = 0; i < 420; i++) {
    const t = rnd() * S, k = Math.floor(rnd() * 4), deep = rnd() ** 4 * 13, len = 3 + rnd() * 20;
    g.fillStyle = `rgba(238,226,205,${0.12 + rnd() * 0.4})`;
    if (k < 2) g.fillRect(t, k ? S - deep : 0, len, deep);
    else g.fillRect(k === 2 ? 0 : S - deep, t, deep, len);
  }
  for (const [x, y] of [[0, 0], [S, 0], [0, S], [S, S]]) {
    const s = g.createRadialGradient(x, y, 0, x, y, 20 + rnd() * 16);
    s.addColorStop(0, "rgba(238,226,205,.75)");
    s.addColorStop(1, "rgba(238,226,205,0)");
    g.fillStyle = s;
    g.fillRect(x - 40, y - 40, 80, 80);
  }
  g.lineWidth = 0.8;
  for (let i = 0; i < 16; i++) {
    const x = rnd() * S, y = rnd() * S;
    g.strokeStyle = `rgba(240,232,215,${rnd() * 0.22})`;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rnd() - 0.5) * 130, y + (rnd() - 0.5) * 130);
    g.stroke();
  }
  return c;
});

function wear(g: CanvasRenderingContext2D, S: number, id: string) {
  g.drawImage(worn[Math.floor(seeded(id)() * worn.length)], 0, 0, S, S);
}
