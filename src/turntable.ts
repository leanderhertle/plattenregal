import * as THREE from "three";
import { coverTexture, vinylTexture } from "./covers";
import type { Track } from "./library";
import { Sleeve } from "./shelf";

const { smoothstep, damp, clamp } = THREE.MathUtils;
const PLATTER = new THREE.Vector3(-0.55, 0.62, 0.1);
const PIVOT = new THREE.Vector3(1.95, 0.95, -1.35);
const ARM = 2.75;
const RPM = 33.3;

/** Armwinkel, bei dem die Nadel im Abstand r von der Plattenmitte steht. */
const reach = Math.hypot(PLATTER.x - PIVOT.x, PLATTER.z - PIVOT.z);
const toCentre = Math.atan2(PLATTER.x - PIVOT.x, PLATTER.z - PIVOT.z);
const armAngle = (r: number) => toCentre + Math.acos((reach ** 2 + ARM ** 2 - r ** 2) / (2 * reach * ARM));

const DISC_FROM_SLEEVE = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -Math.PI / 2));
const vinyl = vinylTexture();

/** Hülle und Scheibe eines Songs auf dem Weg zwischen Regal und Plattenspieler. */
class Act {
  readonly sleeve = new Sleeve();
  readonly disc = new THREE.Group();
  private label = new THREE.MeshStandardMaterial({ roughness: 0.6 });
  time = 0;
  leaving = false;

  constructor(readonly track: Track, readonly record: string, readonly home: THREE.Object3D, scene: THREE.Object3D) {
    this.sleeve.set(track);
    this.sleeve.showCover(true);
    this.label.map = coverTexture(track);
    this.sleeve.cover.material.map = coverTexture(track, "large");
    const body = new THREE.Mesh(new THREE.CylinderGeometry(1.47, 1.47, 0.035, 96), [
      new THREE.MeshStandardMaterial({ color: "#0c0c0e", roughness: 0.4 }),
      new THREE.MeshStandardMaterial({ map: vinyl, roughness: 0.32, metalness: 0.15 }),
      new THREE.MeshStandardMaterial({ map: vinyl, roughness: 0.32 }),
    ]);
    body.castShadow = body.receiveShadow = true;
    const label = new THREE.Mesh(new THREE.CircleGeometry(0.5, 48).rotateX(-Math.PI / 2), this.label);
    label.position.y = 0.019;
    label.receiveShadow = true;
    const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.1, 12), new THREE.MeshStandardMaterial({ color: "#ddd", metalness: 0.9, roughness: 0.3 }));
    this.disc.add(body, label, hole);
    scene.add(this.sleeve.mesh, this.disc);
  }

  dispose() {
    this.sleeve.mesh.removeFromParent();
    this.disc.removeFromParent();
    this.label.dispose();
  }
}

export class Turntable {
  readonly group = new THREE.Group();
  private platter = new THREE.Group();
  private arm = new THREE.Group();
  private led = new THREE.MeshStandardMaterial({ color: "#301008", emissive: "#ff5a2a", emissiveIntensity: 0 });
  private deck = new THREE.MeshPhysicalMaterial({ color: "#0e0d0d", roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 });
  private metal = new THREE.MeshStandardMaterial({ color: "#cfc9bd", metalness: 1, roughness: 0.24 });
  private acts: Act[] = [];
  private speed = 0;
  private spin = 0;
  private stand = new THREE.Object3D();
  private rest = armAngle(1.4) + 0.42;
  /** Liegt die Nadel in der Rille? */
  needleDown = false;
  /** Wird gerufen, sobald eine zurückgestellte Platte wieder im Regal ist. */
  onReturned: (record: string) => void = () => {};

  constructor(private scene: THREE.Scene, wood: THREE.Material) {
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
      const geometry = new THREE.BoxGeometry(w, h, d);
      const uv = geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / 7 + x * 0.13, (uv.getY(i) * Math.max(h, i > 7 && i < 16 ? d : h)) / 7 + y * 0.31);
      const mesh = new THREE.Mesh(geometry, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      return mesh;
    };
    const cyl = (r1: number, r2: number, h: number, m: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, 64), m);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const dark = new THREE.MeshStandardMaterial({ color: "#19191b", roughness: 0.75 });

    // Sideboard
    box(10.4, 0.3, 5.6, 1.2, -0.15, -0.6, wood);
    box(10.2, 5.7, 5.2, 1.2, -3.15, -0.7, wood);
    for (const x of [-1.3, 3.7]) box(4.9, 2.6, 0.06, x, -1.75, 1.93, wood);
    for (const x of [-1.3, 3.7]) box(1.1, 0.09, 0.14, x, -0.85, 2.0, this.metal);

    // Gerät
    box(5.3, 0.42, 4.1, 0, 0.33, 0, this.deck);
    for (const [x, z] of [[-2.2, -1.6], [2.2, -1.6], [-2.2, 1.6], [2.2, 1.6]]) cyl(0.24, 0.28, 0.14, dark, this.group, x, 0.07, z);
    this.platter.position.copy(PLATTER);
    this.group.add(this.platter);
    cyl(1.6, 1.6, 0.1, this.metal, this.platter, 0, -0.03);
    cyl(1.5, 1.5, 0.02, dark, this.platter, 0, 0.03);
    // Kleine Punkte am Tellerrand, damit man auch ohne Platte die Drehung sieht
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      cyl(0.018, 0.018, 0.012, dark, this.platter, Math.cos(a) * 1.55, 0.024, Math.sin(a) * 1.55);
    }
    cyl(0.17, 0.19, 0.1, this.metal, this.group, -2.2, 0.58, 1.6);
    cyl(0.05, 0.05, 0.05, this.led, this.group, -1.8, 0.56, 1.7);

    // Tonarm, zeigt in Ruhe nach +z
    cyl(0.34, 0.38, 0.14, this.metal, this.group, PIVOT.x, 0.6, PIVOT.z);
    cyl(0.13, 0.13, 0.4, this.metal, this.group, PIVOT.x, 0.76, PIVOT.z);
    this.arm.position.copy(PIVOT);
    this.arm.rotation.order = "YXZ";
    this.group.add(this.arm);
    cyl(0.045, 0.045, ARM + 0.35, this.metal, this.arm, 0, 0, ARM / 2 - 0.3).rotation.x = Math.PI / 2;
    cyl(0.17, 0.17, 0.42, dark, this.arm, 0, 0, -0.5).rotation.x = Math.PI / 2;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.42), dark);
    head.position.set(0, -0.04, ARM - 0.08);
    head.castShadow = true;
    const needle = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.2, 8).rotateX(Math.PI), this.metal);
    needle.position.set(0, -0.16, ARM);
    this.arm.add(head, needle);
    this.arm.rotation.y = this.rest;

    // Platz der Hülle: angelehnt hinter dem Gerät
    this.stand.position.set(-0.55, 1.62, -2.55);
    this.stand.rotation.set(-0.12, -Math.PI / 2, 0, "XYZ");
    this.group.add(this.stand);
  }

  /** Legt eine neue Platte auf. Eine vorhandene geht vorher zurück ins Regal. */
  put(track: Track, record: string, home: THREE.Object3D) {
    for (const a of this.acts) {
      if (a.leaving) continue;
      a.leaving = true;
      a.time = 0;
    }
    const act = new Act(track, record, home, this.scene);
    act.time = this.acts.length ? -0.9 : 0;
    this.acts.push(act);
  }

  get current() {
    return this.acts.find((a) => !a.leaving) ?? null;
  }

  update(dt: number, playing: boolean, progress: number): boolean {
    const wasMoving = this.acts.some((a) => a.leaving || a.time < 3.4);
    this.group.updateWorldMatrix(true, true);
    const act = this.current;
    const landed = !!act && act.time > 2.2;

    const wanted = playing && (landed || this.acts.some((a) => a.leaving)) ? 1 : 0;
    this.speed = Math.abs(this.speed - wanted) < 0.004 ? wanted : damp(this.speed, wanted, 2.6, dt);
    this.spin -= this.speed * dt * (RPM / 60) * Math.PI * 2;
    this.platter.rotation.y = this.spin;
    this.led.emissiveIntensity = damp(this.led.emissiveIntensity, playing ? 2.5 : 0, 8, dt);

    // Tonarm: erst schwenken, dann absenken
    const over = landed && act.time > 2.4;
    const yaw = over ? armAngle(1.38 - 0.78 * clamp(progress, 0, 1)) : this.rest;
    this.arm.rotation.y = damp(this.arm.rotation.y, yaw, 4.5, dt);
    const close = Math.abs(this.arm.rotation.y - yaw) < 0.03;
    const pitch = over && close && playing ? 0.045 : -0.09;
    this.arm.rotation.x = damp(this.arm.rotation.x, pitch, 6, dt);
    this.needleDown = over && close && playing && this.arm.rotation.x > 0;
    const armMoving = Math.abs(this.arm.rotation.y - yaw) > 0.001 || Math.abs(this.arm.rotation.x - pitch) > 0.001;

    for (const a of [...this.acts]) {
      a.time += dt;
      this.place(a);
      if (a.leaving && a.time > 1.25) {
        a.dispose();
        this.acts.splice(this.acts.indexOf(a), 1);
        this.onReturned(a.record);
      }
    }
    return wasMoving || armMoving;
  }

  private place(a: Act) {
    // Zurück ins Regal läuft derselbe Weg rückwärts, nur schneller.
    const t = a.leaving ? 2.3 * (1 - clamp(a.time / 1.2, 0, 1)) : a.time;
    const sleeve = a.sleeve.mesh;
    const go = smoothstep(t, 0.15, 1.25);
    this.stand.getWorldPosition(v1);
    this.stand.getWorldQuaternion(q1);
    sleeve.position.lerpVectors(a.home.position, v1, go);
    sleeve.position.z += Math.sin(go * Math.PI) * 3.2 + smoothstep(t, 0, 0.3) * (1 - go) * 0.6;
    sleeve.position.y += Math.sin(go * Math.PI) * 1.1;
    sleeve.quaternion.slerpQuaternions(a.home.quaternion, q1, smoothstep(t, 0, 0.9));

    // Scheibe: steckt in der Hülle, gleitet nach oben heraus, legt sich flach
    const out = smoothstep(t, 1.05, 1.5);
    const over = smoothstep(t, 1.35, 1.95);
    const down = smoothstep(t, 1.9, 2.25);
    this.disc(a, sleeve, out, over, down);
  }

  private disc(a: Act, sleeve: THREE.Object3D, out: number, over: number, down: number) {
    v1.set(0, out * 2.4, 0).applyQuaternion(sleeve.quaternion).add(sleeve.position);
    this.platter.getWorldPosition(v2);
    v2.y += 0.062 + (1 - down) * 1.5;
    a.disc.position.lerpVectors(v1, v2, over);
    q1.multiplyQuaternions(sleeve.quaternion, DISC_FROM_SLEEVE);
    this.platter.getWorldQuaternion(q2);
    a.disc.quaternion.slerpQuaternions(q1, q2, over);
    a.disc.visible = out > 0.001; // vorher ganz in der Hülle verborgen
  }
}

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
