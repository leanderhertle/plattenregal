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
  return c;
}

/** Hält die zuletzt gebrauchten Cover im Speicher und gibt alte wieder frei. */
const cache = new Map<string, THREE.Texture>();
const LIMIT = 90;
let changed = () => {};
export const onCoverLoaded = (f: () => void) => (changed = f);

export function coverTexture(track: Track): THREE.Texture {
  let t = cache.get(track.id);
  if (t) {
    cache.delete(track.id);
  } else {
    const { c, g } = track.cover ? canvas(SIZE, SIZE) : { c: drawDemoCover(track), g: null };
    t = texture(c);
    if (track.cover && g) {
      g.fillStyle = palette(track)[0];
      g.fillRect(0, 0, SIZE, SIZE);
      const img = new Image();
      img.crossOrigin = "anonymous";
      const target = t;
      img.onload = () => {
        g.drawImage(img, 0, 0, SIZE, SIZE);
        target.needsUpdate = true;
        changed();
      };
      img.src = track.cover;
    }
  }
  cache.set(track.id, t);
  if (cache.size > LIMIT) {
    const [id, old] = cache.entries().next().value!;
    old.dispose(); // three.js lädt sie von selbst neu hoch, falls sie noch sichtbar ist
    cache.delete(id);
  }
  return t;
}

const SPINE_W = 28, SPINE_H = 600;

export class SpineTexture {
  private readonly g: CanvasRenderingContext2D;
  readonly map: THREE.CanvasTexture;

  constructor() {
    const { c, g } = canvas(SPINE_W, SPINE_H);
    this.g = g;
    this.map = texture(c);
  }

  draw(track: Track) {
    const { g } = this;
    const [bg, a] = palette(track);
    g.fillStyle = bg;
    g.fillRect(0, 0, SPINE_W, SPINE_H);
    g.fillStyle = a;
    g.fillRect(0, SPINE_H - 46, SPINE_W, 22);
    g.save();
    g.translate(SPINE_W / 2, 26);
    g.rotate(Math.PI / 2);
    g.textBaseline = "middle";
    g.fillStyle = contrast(bg);
    g.font = `700 20px ${FONT}`;
    g.fillText(track.title, 0, 1, 300);
    const w = Math.min(300, g.measureText(track.title).width);
    g.font = `450 18px ${FONT}`;
    g.fillText(track.artist, w + 16, 1, SPINE_H - 100 - w);
    g.restore();
    this.map.needsUpdate = true;
  }
}

export function plateTexture(text: string, bg: string, ink: string) {
  const { c, g } = canvas(640, 84);
  g.fillStyle = bg;
  g.fillRect(0, 0, 640, 84);
  g.fillStyle = ink;
  g.font = `650 50px ${FONT}`;
  g.textBaseline = "middle";
  g.textAlign = "center";
  g.fillText(text, 320, 45, 600);
  return texture(c);
}

export function woodTexture(base: string, dark: string, strength: number) {
  const { c, g } = canvas(1024, 256);
  const rnd = seeded("holz");
  g.fillStyle = base;
  g.fillRect(0, 0, 1024, 256);
  g.strokeStyle = dark;
  for (let i = 0; i < 190; i++) {
    const y = rnd() * 256, amp = 1 + rnd() * 5, phase = rnd() * 7, len = 90 + rnd() * 160;
    g.globalAlpha = strength * (0.05 + rnd() * 0.22);
    g.lineWidth = 0.5 + rnd() * 2.4;
    g.beginPath();
    for (let x = 0; x <= 1024; x += 16) g.lineTo(x, y + Math.sin(x / len + phase) * amp);
    g.stroke();
  }
  const t = texture(c);
  t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
  return t;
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
  // Lichtkeile, an denen man das Drehen sieht
  const shine = g.createConicGradient(0.4, 512, 512);
  for (let i = 0; i <= 8; i++) shine.addColorStop(i / 8, i % 4 === 1 ? "rgba(255,240,215,.17)" : "rgba(255,255,255,0)");
  g.fillStyle = shine;
  g.beginPath();
  g.arc(512, 512, 500, 0, 7);
  g.arc(512, 512, 190, 0, 7, true);
  g.fill();
  return texture(c);
}
