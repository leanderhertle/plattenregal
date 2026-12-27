import * as THREE from "three";
import { METER, photoMaterial, roundBox } from "./assets";
import { seeded } from "./library";
import { merge, paint, part, shadow } from "./props";

/** Möbel, die es als freien Scan nicht passend gibt. Alle Maße in Metern. */

const v = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
const v2 = (points: number[][]) => points.map(([x, y]) => new THREE.Vector2(x, y));

/** Weiche Drehform aus wenigen Stützpunkten [Radius, Höhe] */
const turned = (points: number[][], round = 48, fine = 60) => {
  const line = new THREE.SplineCurve(v2(points)).getPoints(fine).map((p) => p.setX(Math.max(0, p.x)));
  if (line[0].y > line.at(-1)!.y) line.reverse(); // von unten nach oben zeigen die Flächen nach außen
  return new THREE.LatheGeometry(line, round);
};

const tube = (points: THREE.Vector3[], r: number, steps = 40) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), steps, r, 10);

// ---- Chesterfield-Sofa ----

/**
 * Eine Rolle Leder läuft in U-Form um Lehne und Arme. Oben sitzen Knöpfe, von ihnen
 * laufen Nähte nach unten. Die Lehne zeigt nach +z, also zur Kamera.
 */
export function chesterfield() {
  const W = 1.75, D = 0.8, R = 0.22, GAP = 0.172;
  const plan = new THREE.CurvePath<THREE.Vector2>();
  plan.add(new THREE.LineCurve(new THREE.Vector2(-W / 2, -D / 2), new THREE.Vector2(-W / 2, D / 2 - R)));
  plan.add(new THREE.QuadraticBezierCurve(new THREE.Vector2(-W / 2, D / 2 - R), new THREE.Vector2(-W / 2, D / 2), new THREE.Vector2(-W / 2 + R, D / 2)));
  plan.add(new THREE.LineCurve(new THREE.Vector2(-W / 2 + R, D / 2), new THREE.Vector2(W / 2 - R, D / 2)));
  plan.add(new THREE.QuadraticBezierCurve(new THREE.Vector2(W / 2 - R, D / 2), new THREE.Vector2(W / 2, D / 2), new THREE.Vector2(W / 2, D / 2 - R)));
  plan.add(new THREE.LineCurve(new THREE.Vector2(W / 2, D / 2 - R), new THREE.Vector2(W / 2, -D / 2)));
  const length = plan.getLength();
  const buttons = Math.round(length / GAP);

  // Querschnitt: außen hoch, über die Rolle, innen hinunter. [nach außen, Höhe]
  const roll = 0.125, top = 0.55;
  const section: THREE.Vector2[] = [new THREE.Vector2(-0.02, 0.09), new THREE.Vector2(-0.015, 0.25), new THREE.Vector2(-0.012, 0.4)];
  for (let i = 0; i <= 30; i++) {
    const a = -1.95 + (i / 30) * 4.9;
    section.push(new THREE.Vector2(Math.cos(a) * roll, top + Math.sin(a) * roll));
  }
  section.push(new THREE.Vector2(-0.14, 0.45), new THREE.Vector2(-0.15, 0.32));
  const profile = new THREE.SplineCurve(section).getSpacedPoints(76);
  const around = 900;
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  const knobs: { at: THREE.Vector3; out: THREE.Vector3 }[] = [];
  for (let i = 0; i <= around; i++) {
    const p = plan.getPointAt(i / around), t = plan.getTangentAt(i / around);
    const out = new THREE.Vector2(-t.y, t.x);
    const cell = (i / around) * buttons;
    const side = Math.abs(cell - Math.round(cell)) * GAP; // Abstand zur nächsten Naht
    let along = 0;
    profile.forEach((q, j) => {
      if (j) along += q.distanceTo(profile[j - 1]);
      const angle = Math.atan2(q.y - top, q.x);
      const rolled = q.y > top - roll * 0.98 ? 1 : 0;
      // Knopfreihe etwas hinter dem Scheitel, tiefe Falte dorthin, flache Naht darunter
      const away = Math.hypot(side, (angle - 1.45) * roll);
      const dimple = 0.034 * Math.exp(-((away / 0.026) ** 2)) + 0.009 * Math.exp(-((away / 0.05) ** 2));
      const seam = (angle < 1.45 ? 0.004 : 0.012) * Math.exp(-((side / 0.005) ** 2)) + (angle < 1.45 ? 0.0025 : 0.008) * Math.exp(-((side / 0.035) ** 2));
      const crumple = 0.0022 * Math.sin(cell * 9.1 + angle * 5) * Math.sin(angle * 11 + cell * 4.3);
      const sink = rolled ? dimple + seam + crumple : seam * 0.35;
      const nx = rolled ? Math.cos(angle) : 1, ny = rolled ? Math.sin(angle) : 0;
      const o = q.x - nx * sink, y = q.y - ny * sink;
      pos.push(p.x + out.x * o, y, p.y + out.y * o);
      uv.push(((i / around) * length) / 0.6, along / 0.6);
      if (i < around && j < profile.length - 1) {
        const a = i * profile.length + j, b = a + profile.length;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    });
    if (Math.abs(cell - Math.round(cell)) < buttons / around / 2) {
      const r = roll - 0.036, a = 1.45;
      knobs.push({ at: v(p.x + out.x * Math.cos(a) * r, top + Math.sin(a) * r, p.y + out.y * Math.cos(a) * r), out: v(out.x * Math.cos(a), Math.sin(a), out.y * Math.cos(a)) });
    }
  }
  const shell = new THREE.BufferGeometry();
  shell.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  shell.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  shell.setIndex(index);
  shell.computeVertexNormals();

  const leather = photoMaterial("leather", [1, 1], { color: "#55301f", roughness: 0.36, side: THREE.DoubleSide, normalScale: new THREE.Vector2(0.3, 0.3), envMapIntensity: 1.3 });
  const g = new THREE.Group();
  part(g, shell, leather);
  const knob = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0125, 14, 10).scale(1, 1, 0.6), leather, knobs.length);
  const o = new THREE.Object3D();
  knobs.forEach((k, i) => {
    o.position.copy(k.at);
    o.lookAt(k.at.clone().add(k.out));
    o.updateMatrix();
    knob.setMatrixAt(i, o.matrix);
  });
  g.add(knob);
  for (let i = 0; i < 3; i++) part(g, roundBox(0.472, 0.17, 0.66, 0.07, 0.6, i * 0.3), leather, (i - 1) * 0.475, 0.39, -0.1);
  part(g, new THREE.BoxGeometry(W - 0.12, 0.26, D - 0.12), leather, 0, 0.21, -0.03);
  const wood = new THREE.MeshStandardMaterial({ color: "#1c0f09", roughness: 0.4 });
  for (const x of [-0.78, 0.78]) for (const z of [-0.3, 0.3]) part(g, turned([[0.025, 0], [0.04, 0.03], [0.03, 0.07], [0.045, 0.1]], 20, 16), wood, x, 0, z);
  g.scale.setScalar(METER);
  return shadow(g);
}

// ---- Hängelampe aus klarem Glas ----

export function glassLamp() {
  const g = new THREE.Group();
  const black = new THREE.MeshStandardMaterial({ color: "#1a1a1b", metalness: 0.7, roughness: 0.42 });
  // Klares Glas sieht man nur an Spiegelungen und am Rand, deshalb wird es zum Bild dazugezählt.
  const glass = new THREE.MeshPhysicalMaterial({ color: "#000", roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02, transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6 });
  glass.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", "float rand = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.6);\noutgoingLight += vec3(1.0, 0.62, 0.32) * (rand * 0.22 + 0.006);\n#include <opaque_fragment>");
  };
  const R = 0.235;
  part(g, new THREE.LatheGeometry(v2([[0.062, 0.2], [0.08, 0.185], [0.15, 0.1], [0.205, 0.035], [R, 0]]), 72), glass);
  part(g, turned([[R, 0], [0.222, -0.05], [0.18, -0.105], [0.11, -0.145], [0.04, -0.16], [0, -0.162]], 72, 40), glass);
  part(g, new THREE.CylinderGeometry(R + 0.004, R + 0.004, 0.012, 72, 1, true), new THREE.MeshStandardMaterial({ color: "#1a1a1b", metalness: 0.7, roughness: 0.4, side: THREE.DoubleSide }));
  for (let i = 0; i < 4; i++) {
    const a = 0.4 + (i * Math.PI) / 2;
    part(g, new THREE.BoxGeometry(0.012, 0.03, 0.014), black, Math.cos(a) * (R + 0.006), 0, Math.sin(a) * (R + 0.006));
  }
  part(g, turned([[0.05, 0.19], [0.066, 0.195], [0.068, 0.235], [0.066, 0.24], [0.066, 0.25]], 40, 30), black);
  part(g, turned([[0.105, 0.245], [0.108, 0.255], [0.1, 0.27], [0.094, 0.33], [0.08, 0.35], [0.02, 0.36], [0, 0.36]], 48, 40), black);
  part(g, new THREE.CylinderGeometry(0.006, 0.006, 1.6, 10), black, 0, 1.15);
  // Birne mit Kohlefaden
  part(g, turned([[0.026, 0.13], [0.03, 0.09], [0.047, 0.03], [0.046, 0], [0.028, -0.03], [0, -0.038]], 32, 30), glass);
  part(g, new THREE.CylinderGeometry(0.026, 0.026, 0.07, 24), black, 0, 0.165);
  const wire = new THREE.MeshStandardMaterial({ color: "#000", emissive: "#ffa64d", emissiveIntensity: 9 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
    part(g, tube([v(x * 0.01, 0.105, z * 0.01), v(x * 0.017, 0.06, z * 0.017), v(x * 0.012, 0.005, z * 0.012)], 0.0016, 12), wire);
  }
  g.scale.setScalar(METER);
  shadow(g);
  g.traverse((o) => (o.castShadow = false));
  return { group: g, wire };
}

// ---- Tischlampe aus Messing ----

export function brassLamp() {
  const g = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({ color: "#b98a3e", metalness: 1, roughness: 0.27 });
  part(g, turned([[0, 0.03], [0.012, 0.03], [0.03, 0.024], [0.062, 0.018], [0.072, 0.008], [0.072, 0]], 56, 40), brass);
  part(g, tube([v(0, 0.02), v(-0.004, 0.08), v(-0.035, 0.15), v(-0.04, 0.22), v(-0.005, 0.272), v(0.03, 0.275)], 0.0052, 60), brass);
  const head = new THREE.Group();
  head.position.set(0.035, 0.27, 0);
  head.rotation.z = 0.42;
  part(head, turned([[0.012, 0.045], [0.014, 0.02], [0.03, 0.012], [0.058, -0.012], [0.074, -0.05]], 56, 40), new THREE.MeshStandardMaterial({ color: "#b98a3e", metalness: 1, roughness: 0.27, side: THREE.DoubleSide }));
  const bulb = new THREE.MeshStandardMaterial({ color: "#000", emissive: "#ffc078", emissiveIntensity: 2.5 });
  part(head, new THREE.SphereGeometry(0.024, 24, 16), bulb, 0, -0.026);
  g.add(head);
  g.scale.setScalar(METER);
  return { group: shadow(g), bulb };
}

// ---- Bierflasche ----

export function beerBottle(seed: string) {
  const rnd = seeded(seed);
  const g = new THREE.Group();
  const glass = new THREE.MeshPhysicalMaterial({ color: "#2a0f04", roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03, emissive: "#3a1404", emissiveIntensity: 0.12 });
  part(g, new THREE.LatheGeometry(v2([[0, 0], [0.027, 0], [0.0305, 0.004], [0.0305, 0.125], [0.028, 0.142], [0.018, 0.165], [0.0135, 0.182], [0.0125, 0.218], [0.0145, 0.221], [0.0145, 0.228], [0.012, 0.23], [0.011, 0.23]]), 40), glass);
  const label = paint(512, 256, (c) => {
    c.fillStyle = "#d8cfba";
    c.fillRect(0, 0, 512, 256);
    c.strokeStyle = "#5a1512";
    c.lineWidth = 8;
    c.strokeRect(14, 14, 484, 228);
    c.fillStyle = "#1d1512";
    c.textAlign = "center";
    c.font = '800 74px "Archivo Variable", sans-serif';
    c.fillText("ALTBAU", 256, 122);
    c.font = '550 30px "Archivo Variable", sans-serif';
    c.fillText("DUNKLES LAGER", 256, 172);
    for (let i = 0; i < 160; i++) {
      c.fillStyle = `rgba(90,60,30,${rnd() * 0.12})`;
      c.fillRect(rnd() * 512, rnd() * 256, rnd() * 60, rnd() * 5);
    }
  });
  const paper = new THREE.MeshStandardMaterial({ map: label, roughness: 0.75 });
  part(g, new THREE.CylinderGeometry(0.0309, 0.0309, 0.062, 40, 1, true, -1.15, 2.3), paper, 0, 0.074);
  part(g, new THREE.CylinderGeometry(0.0136, 0.0146, 0.022, 32, 1, true), paper, 0, 0.187);
  g.rotation.y = (rnd() - 0.5) * 1.1;
  g.scale.setScalar(METER);
  return shadow(g);
}

// ---- E-Gitarre auf Ständer ----

export function guitar() {
  const g = new THREE.Group();
  // Korpus mit einem Ausschnitt unten rechts am Hals
  const s = new THREE.Shape();
  s.moveTo(-0.03, 0.182);
  s.bezierCurveTo(-0.075, 0.2, -0.142, 0.192, -0.147, 0.125);
  s.bezierCurveTo(-0.15, 0.075, -0.115, 0.05, -0.118, 0.005);
  s.bezierCurveTo(-0.122, -0.045, -0.166, -0.065, -0.165, -0.135);
  s.bezierCurveTo(-0.163, -0.215, -0.085, -0.222, 0, -0.222);
  s.bezierCurveTo(0.085, -0.222, 0.163, -0.215, 0.165, -0.135);
  s.bezierCurveTo(0.166, -0.065, 0.122, -0.045, 0.116, 0.005);
  s.bezierCurveTo(0.112, 0.045, 0.142, 0.07, 0.142, 0.115);
  s.bezierCurveTo(0.142, 0.158, 0.11, 0.166, 0.092, 0.135);
  s.bezierCurveTo(0.078, 0.108, 0.045, 0.1, 0.032, 0.125);
  s.lineTo(0.03, 0.182);
  s.closePath();
  const burst = paint(512, 768, (c) => {
    c.fillStyle = "#d9812c";
    c.fillRect(0, 0, 512, 768);
    const rnd = seeded("esche");
    for (let i = 0; i < 170; i++) {
      c.fillStyle = `rgba(${rnd() > 0.5 ? "255,196,110" : "110,42,8"},${rnd() * 0.2})`;
      c.fillRect(rnd() * 512, 0, 1 + rnd() * 5, 768);
    }
    c.filter = "blur(26px)";
    c.lineJoin = "round";
    const path = new Path2D();
    s.getPoints(30).forEach((p, i) => path[i ? "lineTo" : "moveTo"](((p.x + 0.18) / 0.36) * 512, (1 - (p.y + 0.25) / 0.5) * 768));
    path.closePath();
    c.strokeStyle = "rgba(130,26,8,.85)";
    c.lineWidth = 190;
    c.stroke(path);
    c.strokeStyle = "#0d0503";
    c.lineWidth = 92;
    c.stroke(path);
  });
  burst.wrapS = burst.wrapT = THREE.ClampToEdgeWrapping;
  const lacquer = new THREE.MeshPhysicalMaterial({ map: burst, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.07 });
  const side = new THREE.MeshPhysicalMaterial({ color: "#0d0503", roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.1 });
  const body = new THREE.ExtrudeGeometry(s, { depth: 0.036, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 5, curveSegments: 32 });
  const uv = body.attributes.uv, pos = body.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) + 0.18) / 0.36, (pos.getY(i) + 0.25) / 0.5);
  part(g, body, lacquer as THREE.Material).material = [lacquer, side] as never;
  const FACE = 0.041;

  const chrome = new THREE.MeshStandardMaterial({ color: "#d8d2c4", metalness: 1, roughness: 0.2 });
  const steel = new THREE.MeshStandardMaterial({ color: "#6d655a", metalness: 0.5, roughness: 0.6 });
  const black = new THREE.MeshStandardMaterial({ color: "#0b0a0a", roughness: 0.4 });
  const white = new THREE.MeshPhysicalMaterial({ color: "#d9cfb6", roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.2 });
  const maple = new THREE.MeshPhysicalMaterial({ color: "#9c6c36", roughness: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.15 });
  const rosewood = new THREE.MeshStandardMaterial({ color: "#2a150d", roughness: 0.5 });

  // Schlagbrett: links am Hals entlang, rechts bis in den Ausschnitt
  const guard = new THREE.Shape();
  guard.moveTo(-0.03, 0.172);
  guard.bezierCurveTo(-0.08, 0.17, -0.105, 0.13, -0.09, 0.08);
  guard.bezierCurveTo(-0.076, 0.03, -0.09, 0.01, -0.07, -0.028);
  guard.lineTo(0.046, -0.028);
  guard.lineTo(0.052, -0.075);
  guard.bezierCurveTo(0.09, -0.08, 0.104, -0.045, 0.1, 0.005);
  guard.bezierCurveTo(0.097, 0.05, 0.128, 0.075, 0.13, 0.115);
  guard.bezierCurveTo(0.13, 0.145, 0.11, 0.145, 0.1, 0.125);
  guard.bezierCurveTo(0.083, 0.095, 0.045, 0.088, 0.03, 0.112);
  guard.closePath();
  part(g, new THREE.ExtrudeGeometry(guard, { depth: 0.0018, bevelSize: 0.0008, bevelThickness: 0.0006, bevelSegments: 2, curveSegments: 20 }), white, 0, 0, FACE);

  part(g, new THREE.BoxGeometry(0.052, 0.5, 0.02), maple, 0, 0.37, 0.03);
  part(g, new THREE.BoxGeometry(0.054, 0.51, 0.006), rosewood, 0, 0.365, 0.0435);
  for (let i = 1; i < 22; i++) {
    const y = 0.62 - 0.648 * (1 - 2 ** (-i / 12));
    part(g, new THREE.BoxGeometry(0.054, 0.0016, 0.0024), steel, 0, y, 0.0472);
    if ([3, 5, 7, 9, 12, 15, 17, 19].includes(i)) part(g, new THREE.CylinderGeometry(0.0032, 0.0032, 0.0006, 14).rotateX(Math.PI / 2), white, 0, y + 0.013, 0.0467);
  }
  // Kopfplatte mit allen sechs Mechaniken auf einer Seite
  const head = new THREE.Shape();
  head.moveTo(-0.022, 0);
  head.bezierCurveTo(-0.024, 0.02, -0.043, 0.026, -0.04, 0.045);
  head.lineTo(-0.033, 0.165);
  head.bezierCurveTo(-0.032, 0.196, 0.004, 0.204, 0.018, 0.184);
  head.bezierCurveTo(0.028, 0.168, 0.018, 0.155, 0.022, 0.14);
  head.lineTo(0.024, 0.04);
  head.bezierCurveTo(0.03, 0.022, 0.022, 0.014, 0.022, 0);
  head.closePath();
  part(g, new THREE.ExtrudeGeometry(head, { depth: 0.013, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 3, curveSegments: 16 }), maple, 0, 0.618, 0.026);
  for (let i = 0; i < 6; i++) {
    const y = 0.668 + i * 0.024, x = -0.024 + i * 0.0012;
    part(g, new THREE.CylinderGeometry(0.0036, 0.0036, 0.022, 12).rotateX(Math.PI / 2), chrome, x, y, 0.046);
    part(g, new THREE.CapsuleGeometry(0.0062, 0.006, 4, 10).rotateZ(Math.PI / 2), chrome, -0.058, y, 0.032);
    const from = v((i - 2.5) * 0.0098, -0.115, 0.053), nut = v((i - 2.5) * 0.0074, 0.62, 0.0475), end = v(x, y, 0.05);
    for (const [a, b] of [[from, nut], [nut, end]]) {
      const r = 0.0009 - i * 0.00009;
      const m = part(g, new THREE.CylinderGeometry(r, r, a.distanceTo(b), 5), steel);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(v(0, 1), b.clone().sub(a).normalize());
    }
  }
  // Tonabnehmer, Steg, Regler
  part(g, new THREE.CapsuleGeometry(0.0075, 0.055, 4, 14).rotateZ(Math.PI / 2), chrome, 0, 0.083, FACE + 0.003);
  part(g, new THREE.BoxGeometry(0.084, 0.088, 0.003), chrome, 0, -0.088, FACE + 0.001);
  const pickup = part(g, new THREE.CapsuleGeometry(0.009, 0.056, 4, 14).rotateZ(Math.PI / 2), black, 0, -0.062, FACE + 0.003);
  pickup.rotation.z = 0.16;
  for (const x of [-0.02, 0, 0.02]) part(g, new THREE.CylinderGeometry(0.005, 0.005, 0.017, 14).rotateZ(Math.PI / 2), chrome, x, -0.115, FACE + 0.007);
  part(g, new THREE.CapsuleGeometry(0.0155, 0.13, 4, 18).scale(1, 1, 0.09), chrome, 0.112, -0.118, FACE + 0.0005);
  for (const y of [-0.095, -0.145]) part(g, new THREE.CylinderGeometry(0.0095, 0.0105, 0.016, 24).rotateX(Math.PI / 2), chrome, 0.112, y, FACE + 0.009);
  part(g, new THREE.CylinderGeometry(0.0022, 0.0022, 0.02, 10).rotateX(1.2), black, 0.112, -0.055, FACE + 0.01);

  const whole = new THREE.Group();
  g.position.set(0, 0.4, 0.02);
  g.rotation.x = -0.17;
  whole.add(g);
  const pole = (a: THREE.Vector3, b: THREE.Vector3, r = 0.008) => {
    const m = part(whole, new THREE.CylinderGeometry(r, r, a.distanceTo(b), 10), black);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(v(0, 1), b.clone().sub(a).normalize());
  };
  pole(v(0, 0.14, -0.02), v(0, 0.82, -0.13));
  pole(v(0, 0.16, -0.02), v(-0.2, 0.005, 0.15));
  pole(v(0, 0.16, -0.02), v(0.2, 0.005, 0.15));
  pole(v(0, 0.4, -0.06), v(0, 0.005, -0.27));
  for (const x of [-0.08, 0.08]) pole(v(x, 0.165, -0.02), v(x, 0.15, 0.1));
  pole(v(-0.08, 0.165, -0.02), v(0.08, 0.165, -0.02));
  whole.scale.setScalar(METER);
  shadow(whole);
  merge(whole);
  // Saiten sind dünner als ein Punkt der Schattenkarte und würden nur flimmern
  whole.traverse((o) => o instanceof THREE.Mesh && o.material === steel && (o.castShadow = false));
  return whole;
}
