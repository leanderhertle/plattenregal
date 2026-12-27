import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

/** Ein Meter in Einheiten des Raums. Eine Plattenhülle (31,5 cm) ist 3,1 Einheiten groß. */
export const METER = 9.84;

const gltf = new GLTFLoader();
// Bilder als normale <img> laden. Der sonst übliche Weg über fetch(blob:) scheitert an strengen Sicherheitsregeln.
gltf.register((parser) => {
  parser.textureLoader = new THREE.TextureLoader(parser.options.manager);
  return { name: "bilder" };
});
const images = new THREE.TextureLoader();
const url = (file: string) => `./assets/${file}`;

function map(file: string, repeat: [number, number], color = false) {
  const t = images.load(url(file));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Fotografiertes Material: Farbe, Relief und Rauheit. */
export function photoMaterial(name: string, repeat: [number, number], options: THREE.MeshStandardMaterialParameters = {}) {
  const arm = map(`${name}_arm.webp`, repeat);
  return new THREE.MeshStandardMaterial({
    map: map(`${name}_farbe.webp`, repeat, true),
    normalMap: map(`${name}_normal.webp`, repeat),
    roughnessMap: arm,
    ...options,
  });
}

/** Lädt ein Möbelstück in echter Größe, Unterkante auf y = 0, mittig in x und z. */
export async function prop(name: string, scale = 1): Promise<THREE.Group> {
  const { scene } = await gltf.loadAsync(url(`${name}.glb`));
  const box = new THREE.Box3().setFromObject(scene);
  const c = box.getCenter(new THREE.Vector3());
  scene.position.sub(new THREE.Vector3(c.x, box.min.y, c.z));
  scene.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
  });
  const g = new THREE.Group();
  g.add(scene);
  g.scale.setScalar(METER * scale);
  return g;
}
