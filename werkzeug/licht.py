"""Berechnet mit Blender Cycles das Licht, das Wände, Möbel und Teppiche weitergeben.

    pip install bpy pillow numpy
    python werkzeug/licht.py room.glb [Samples]

room.glb kommt aus zimmer-export.js. Das Ergebnis sind public/assets/licht_*.webp.
Die ausgegebenen Zahlen gehören in BOUNCE in src/room.ts. Nötig ist das nur, wenn
Lampen, Wände oder große Möbel umziehen. Die Lampen hier müssen zu src/room.ts passen.
"""
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "public" / "assets"
SIZES = {"back": (1024, 490), "right": (512, 232), "floor": (768, 794),
         "ceiling": (384, 397), "rug1": (512, 342), "rug2": (384, 204)}


def to_blender(x, y, z):
    return Vector((x, -z, y))


def linear(hex_color):
    values = [int(hex_color[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in values]


def light(kind, color, candela, position, target=None, angle=0.0, size=0.3):
    data = bpy.data.lights.new("lampe", kind)
    data.color = linear(color)
    data.energy = candela * 4 * math.pi
    data.shadow_soft_size = size
    lamp = bpy.data.objects.new("lampe", data)
    bpy.context.scene.collection.objects.link(lamp)
    lamp.location = to_blender(*position)
    if target:
        data.spot_size = 2 * angle
        data.spot_blend = 1
        lamp.rotation_euler = (to_blender(*target) - lamp.location).to_track_quat("-Z", "Y").to_euler()


def load(path, samples):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    cycles = scene.cycles
    cycles.samples = samples
    cycles.max_bounces, cycles.diffuse_bounces = 6, 5
    cycles.glossy_bounces, cycles.transmission_bounces = 2, 2
    cycles.caustics_reflective = cycles.caustics_refractive = False
    cycles.sample_clamp_indirect = 3
    light("SPOT", "#ffd8b0", 1900, (-3, 25.5, 19), (1, 6, 0), 0.62)
    light("SPOT", "#ffcfa0", 2400, (20.5, 24.5, 14), (19, 0, 4), 0.72)
    light("SPOT", "#7f9dff", 250, (6, 21, 56), (32, 11, -2.6), 0.22)
    for x in (9.8, 13, 16.2):
        light("POINT", "#ff3a20", 24, (x, 12, -1.5), size=0.5)
    light("POINT", "#ffb066", 40, (20.6, 18.3, 7), size=0.5)
    light("POINT", "#ff9340", 84, (34.5, 15.5, 1.6))
    light("POINT", "#ffb46a", 28, (9.8, 6.5, 0.5))
    for material in bpy.data.materials:
        for node in material.node_tree.nodes if material.use_nodes else ():
            if node.type == "BSDF_PRINCIPLED":
                node.inputs["Emission Strength"].default_value = 0
    return {o.name.split("_")[1].split(".")[0]: o for o in scene.objects if o.name.startswith("BAKE_")}


def bake(name, mesh):
    width, height = SIZES[name]
    image = bpy.data.images.new(name, width, height, float_buffer=True)
    mesh.data = mesh.data.copy()
    material = mesh.data.materials[0].copy()
    mesh.data.materials[0] = material
    nodes = material.node_tree.nodes
    target = nodes.new("ShaderNodeTexImage")
    target.image = image
    for node in nodes:
        node.select = node == target
    nodes.active = target
    bpy.ops.object.select_all(action="DESELECT")
    mesh.select_set(True)
    bpy.context.view_layer.objects.active = mesh
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"INDIRECT"}, margin=4, use_clear=True)
    # Die Zeilen bleiben, wie sie sind: Der glTF-Import hat v schon umgedreht.
    return np.array(image.pixels[:], dtype=np.float32).reshape(height, width, 4)[:, :, :3]


def blur(a, sigma=3):
    kernel = np.exp(-np.arange(-3 * sigma, 3 * sigma + 1) ** 2 / (2 * sigma * sigma))
    kernel /= kernel.sum()
    for axis in (0, 1):
        pad = [(3 * sigma, 3 * sigma) if i == axis else (0, 0) for i in range(3)]
        a = np.apply_along_axis(lambda v: np.convolve(v, kernel, "valid"), axis, np.pad(a, pad, mode="edge"))
    return a


def save(name, a):
    """Speichert das Bild und gibt zurück, mit welchem Wert es malgenommen werden muss."""
    a = blur(np.minimum(a, np.percentile(a, 99.97)))
    if name in ("back", "floor"):  # links läuft das Zimmer ohne Lichtkarte weiter
        fade = np.clip(np.arange(a.shape[1]) / (a.shape[1] * 0.12), 0, 1)
        a = a * (fade * fade * (3 - 2 * fade))[None, :, None]
    # Das Neon färbt sonst alles rot
    grey = (a @ np.array([0.35, 0.5, 0.15]))[..., None] * np.array([1.15, 1, 0.8])
    a = (a * 0.55 + grey * 0.45) * math.pi
    scale = float(np.percentile(a, 99.95))
    v = np.clip(a / scale, 0, 1)
    v = np.where(v <= 0.0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - 0.055) * 255
    v = v + np.random.rand(*v.shape) - 0.5  # gegen Stufen in den Schatten
    Image.fromarray(np.clip(v, 0, 255).astype("uint8")).save(OUT / f"licht_{name}.webp", quality=92)
    return round(scale, 4)


if __name__ == "__main__":
    planes = load(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 260)
    print(json.dumps({name: save(name, bake(name, mesh)) for name, mesh in planes.items()}))
