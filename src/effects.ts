import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { SMAAPass } from "three/addons/postprocessing/SMAAPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { N8AOPass } from "n8ao";

const LENS = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5;
      float r = dot(c, c);
      vec3 col;
      col.r = texture2D(tDiffuse, vUv - c * r * 0.004).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv + c * r * 0.004).b;
      // Filmkurve: tiefere Schatten, ohne die Farben hochzudrehen
      col = max(col, 0.0);
      float g = dot(col, vec3(0.3, 0.59, 0.11));
      col *= mix(1.0, g * (3.0 - 2.0 * g), 0.72);
      col = max(col + (col - vec3(dot(col, vec3(0.3, 0.59, 0.11)))) * 0.12, 0.0);
      float l = dot(col, vec3(0.3, 0.59, 0.11));
      col = mix(col * vec3(0.96, 1.0, 1.05), col * vec3(1.05, 1.0, 0.93), smoothstep(0.02, 0.5, l));
      col *= 1.0 - smoothstep(0.12, 0.62, r) * 0.6;
      col += (hash(gl_FragCoord.xy + fract(time) * 100.0) - 0.5) * 0.028;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

/** Tiefenunschärfe aus der Tiefe, die der Schattendurchgang ohnehin schon hat. */
const DOF = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, near: { value: 0.5 }, far: { value: 160 }, focus: { value: 20 }, strength: { value: 1 }, aspect: { value: 1.7 } },
  vertexShader: LENS.vertexShader,
  fragmentShader: `
    uniform sampler2D tDiffuse, tDepth; uniform float near, far, focus, strength, aspect; varying vec2 vUv;
    float dist(vec2 uv){ float z = texture2D(tDepth, uv).r; return near * far / (far - z * (far - near)); }
    float blur(float d){ return clamp(max(0.0, abs(1.0 - focus / d) - 0.1) * 0.028 * strength, 0.0, 0.0085); }
    vec3 safe(vec3 c){ return clamp(c, 0.0, 60.0); }
    void main(){
      float d0 = dist(vUv), r0 = blur(d0);
      vec3 sum = safe(texture2D(tDiffuse, vUv).rgb); float total = 1.0;
      float turn = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;
      for (int i = 1; i <= 36; i++) {
        float k = sqrt(float(i) / 36.0) * 0.0085, a = float(i) * 2.39996 + turn;
        vec2 uv = vUv + vec2(cos(a), sin(a) * aspect) * k;
        float d = dist(uv), r = blur(d);
        if (d > d0) r = min(r, r0 * 1.6); // Unscharfer Hintergrund darf scharfe Kanten nicht überstrahlen
        float w = smoothstep(k * 0.75, k * 1.05, r + 0.00001);
        sum += safe(texture2D(tDiffuse, uv).rgb) * w; total += w;
      }
      gl_FragColor = vec4(sum / total, 1.0);
    }`,
};

export type Quality = "hoch" | "mittel" | "sparsam";

/** Kantenschatten, Neonschein und Kamera-Look. */
export class Effects {
  private composer: EffectComposer;
  private ao: InstanceType<typeof N8AOPass>;
  private plain: RenderPass;
  private bloom: UnrealBloomPass;
  private dof = new ShaderPass(DOF);
  private lens = new ShaderPass(LENS);
  private quality: Quality = "hoch";
  private size = [1, 1];

  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    // Zeichnet die Szene selbst und legt weiche Kantenschatten darüber
    this.ao = new N8AOPass(scene, camera, 1, 1);
    this.ao.configuration.aoRadius = 1.6;
    this.ao.configuration.distanceFalloff = 1;
    this.ao.configuration.intensity = 3.2;
    this.ao.configuration.halfRes = true;
    this.ao.configuration.gammaCorrection = false;
    this.ao.setQualityMode("Medium");
    this.plain = new RenderPass(scene, camera);
    this.plain.enabled = false;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.38, 0.65, 1.1);
    for (const p of [this.ao, this.plain, this.dof, this.bloom, new OutputPass(), new SMAAPass(), this.lens]) this.composer.addPass(p);
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.ao.enabled = q === "hoch";
    this.plain.enabled = !this.ao.enabled;
    this.dof.enabled = this.ao.enabled;
    this.bloom.enabled = q !== "sparsam";
    this.setSize(this.size[0], this.size[1]);
  }

  setSize(w: number, h: number) {
    this.size = [w, h];
    const ratio = Math.min(devicePixelRatio, { hoch: 1.5, mittel: 1.25, sparsam: 0.85 }[this.quality]);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
  }

  /** Entfernung, die scharf ist, und wie offen die Blende steht */
  focus(distance: number, strength: number) {
    const u = this.dof.uniforms;
    u.focus.value = distance; // die Kamera fährt schon weich
    u.strength.value = strength;
    u.aspect.value = this.size[0] / this.size[1];
    u.tDepth.value = this.ao.beautyRenderTarget.depthTexture;
  }

  render(time: number) {
    this.lens.uniforms.time.value = time % 10;
    this.composer.render();
  }
}
