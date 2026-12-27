// Schreibt das Zimmer als room.glb für licht.py.
// Benutzung: `npm run dev`, Seite öffnen, kurz warten, diese Datei in die Browser-Konsole kopieren.
// Die Seite danach neu laden, denn Lampen, Staub und Schein fehlen ihr dann.
(async () => {
  const { GLTFExporter } = await import("/node_modules/three/examples/jsm/exporters/GLTFExporter.js");
  const { scene, room } = window.regal.stage;
  room.leftSide.children[0].visible = false;
  const drop = [];
  scene.traverse((o) => {
    if (o.isPoints || o.isSprite || o.isLight || (o.isMesh && (o.material.colorWrite === false || o.material.blending === 2))) drop.push(o);
  });
  for (const o of drop) o.removeFromParent();
  for (const [name, mesh] of Object.entries(room.planes)) mesh.name = `BAKE_${name}`;
  const glb = await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: true, maxTextureSize: 256 });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([glb]));
  a.download = "room.glb";
  a.click();
})();
