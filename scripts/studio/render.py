"""Run inside Blender in background mode on an owned, packed scene."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sys
import bpy

parser = argparse.ArgumentParser()
parser.add_argument("--start", type=int, default=1)
parser.add_argument("--end", type=int, default=1)
parser.add_argument("--samples", type=int, default=64)
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
if not 0 <= args.end - args.start < 600 or not 1 <= args.samples <= 4096:
    parser.error("Choose 1 to 600 frames and 1 to 4096 samples")
scene = bpy.context.scene
if not scene.camera or not bpy.data.filepath:
    raise RuntimeError("Save a packed scene with an active camera")
if any(i.source == "FILE" and not i.packed_file for i in bpy.data.images if i.users):
    raise RuntimeError("Pack texture files before rendering")
if bpy.data.libraries:
    raise RuntimeError("Make linked libraries local first")
def checksum(path):
    with open(path, "rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()
key = hashlib.sha256((checksum(bpy.data.filepath) + checksum(__file__) + bpy.app.version_string + str(args.samples)).encode()).hexdigest()
dest = Path(".studio") / "blender" / key
dest.mkdir(exist_ok=True, parents=True)
scene.render.engine = "CYCLES"
scene.cycles.samples = args.samples
scene.cycles.use_denoising = False
scene.render.film_transparent = True
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
for frame in range(args.start, args.end + 1):
    target = dest / f"{frame:05d}.png"
    meta = target.with_suffix(".json")
    cached = target.is_file() and meta.is_file() and json.loads(meta.read_text())["digest"] == checksum(target)
    if not cached:
        scene.frame_set(frame)
        temp = target.with_suffix(".part.png")
        scene.render.filepath = str(temp.resolve())
        bpy.ops.render.render(write_still=True)
        os.replace(temp, target)
        tmp = meta.with_suffix(".tmp")
        tmp.write_text(json.dumps({"frame": frame, "digest": checksum(target)}))
        os.replace(tmp, meta)
    print(json.dumps({"frame": frame, "file": str(target), "cached": cached}))
