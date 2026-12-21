"""TERRAFORM architectural scenes. Run with Blender 4.5:
blender -b --python studio.py -- --scene villa --shot hero --out OUT.png [--w 1920 --h 1080 --samples 96]
blender -b --python studio.py -- --scene villa --walk 1 --end 40 --out DIR   (walkthrough sequence)
Original geometry, procedural materials. No external assets."""
import bpy, sys, math, random, argparse, os
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--scene", default="villa")
ap.add_argument("--shot", default="hero")
ap.add_argument("--walk", type=int, default=0)
ap.add_argument("--end", type=int, default=40)
ap.add_argument("--out", default="out.png")
ap.add_argument("--w", type=int, default=1920)
ap.add_argument("--h", type=int, default=1080)
ap.add_argument("--samples", type=int, default=64)
A = ap.parse_args(argv)
random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
M = {}

def node_mat(name, build):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs[0], out.inputs[0])
    build(nt, bsdf, out)
    M[name] = m
    return m

def texcoord(nt, scale=1.0):
    tc = nt.nodes.new("ShaderNodeTexCoord"); mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (scale,) * 3
    nt.links.new(tc.outputs["Object"], mp.inputs[0]); return mp.outputs[0]

def ramp(nt, stops):
    r = nt.nodes.new("ShaderNodeValToRGB")
    r.color_ramp.elements[0].position, r.color_ramp.elements[0].color = stops[0]
    r.color_ramp.elements[1].position, r.color_ramp.elements[1].color = stops[-1]
    for p, c in stops[1:-1]:
        e = r.color_ramp.elements.new(p); e.color = c
    return r

def noise(nt, vec, scale, detail=8, rough=0.55):
    n = nt.nodes.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale
    n.inputs["Detail"].default_value = detail; n.inputs["Roughness"].default_value = rough
    nt.links.new(vec, n.inputs["Vector"]); return n

def bump(nt, bsdf, height, strength=0.2, dist=0.01):
    b = nt.nodes.new("ShaderNodeBump"); b.inputs["Strength"].default_value = strength
    b.inputs["Distance"].default_value = dist
    nt.links.new(height, b.inputs["Height"]); nt.links.new(b.outputs[0], bsdf.inputs["Normal"])

def stone(name, light, dark, rough=0.6, bands=True, scale=1.0, bump_s=0.25):
    def b(nt, bsdf, out):
        v = texcoord(nt, scale)
        n = noise(nt, v, 1.3, 10, 0.55)
        r = ramp(nt, [(0.28, dark), (0.72, light)])
        if bands:
            w = nt.nodes.new("ShaderNodeTexWave"); w.inputs["Scale"].default_value = 3.5
            w.inputs["Distortion"].default_value = 6; w.inputs["Detail"].default_value = 3
            nt.links.new(v, w.inputs["Vector"])
            mix = nt.nodes.new("ShaderNodeMath"); mix.operation = "MULTIPLY_ADD"
            nt.links.new(w.outputs["Fac"], mix.inputs[0]); mix.inputs[1].default_value = 0.14
            nt.links.new(n.outputs["Fac"], mix.inputs[2]); nt.links.new(mix.outputs[0], r.inputs[0])
        else:
            nt.links.new(n.outputs["Fac"], r.inputs[0])
        nt.links.new(r.outputs[0], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = rough
        n2 = noise(nt, v, 60, 6, 0.6); bump(nt, bsdf, n2.outputs["Fac"], bump_s)
    return node_mat(name, b)

def plain(name, col, rough=0.5, metal=0.0, bump_scale=0.0, spec=0.5, sheen=0.0):
    def b(nt, bsdf, out):
        bsdf.inputs["Base Color"].default_value = col
        bsdf.inputs["Roughness"].default_value = rough
        bsdf.inputs["Metallic"].default_value = metal
        bsdf.inputs["Specular IOR Level"].default_value = spec
        if sheen: bsdf.inputs["Sheen Weight"].default_value = sheen
        if bump_scale:
            n = noise(nt, texcoord(nt, 1), 120, 5, 0.6); bump(nt, bsdf, n.outputs["Fac"], bump_scale)
    return node_mat(name, b)

def concrete(name, col, planks=False):
    def b(nt, bsdf, out):
        v = texcoord(nt, 1)
        n = noise(nt, v, 9, 10, 0.65)
        r = ramp(nt, [(0.3, tuple(c * 0.8 for c in col[:3]) + (1,)), (0.7, col)])
        nt.links.new(n.outputs["Fac"], r.inputs[0]); nt.links.new(r.outputs[0], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.78
        h = noise(nt, v, 140, 6, 0.6)
        if planks:
            sep = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(v, sep.inputs[0])
            w = nt.nodes.new("ShaderNodeTexWave"); w.wave_type = "BANDS"; w.bands_direction = "Z"
            w.inputs["Scale"].default_value = 2.2; w.inputs["Distortion"].default_value = 0.5
            nt.links.new(v, w.inputs["Vector"])
            add = nt.nodes.new("ShaderNodeMath"); add.operation = "ADD"
            nt.links.new(w.outputs["Fac"], add.inputs[0]); nt.links.new(h.outputs["Fac"], add.inputs[1])
            bump(nt, bsdf, add.outputs[0], 0.2)
        else:
            bump(nt, bsdf, h.outputs["Fac"], 0.15)
    return node_mat(name, b)

def timber(name, light, dark, rough=0.45):
    def b(nt, bsdf, out):
        v = texcoord(nt, 1)
        w = nt.nodes.new("ShaderNodeTexWave"); w.inputs["Scale"].default_value = 2.0
        w.inputs["Distortion"].default_value = 8; w.inputs["Detail"].default_value = 2
        w.inputs["Detail Scale"].default_value = 4
        n = noise(nt, v, 25, 6, 0.5)
        vm = nt.nodes.new("ShaderNodeMapping"); vm.inputs["Scale"].default_value = (1, 0.04, 1)
        nt.links.new(v, vm.inputs[0]); nt.links.new(vm.outputs[0], w.inputs["Vector"])
        r = ramp(nt, [(0.2, dark), (0.8, light)])
        add = nt.nodes.new("ShaderNodeMath"); add.operation = "ADD"
        nt.links.new(w.outputs["Fac"], add.inputs[0]); nt.links.new(n.outputs["Fac"], add.inputs[1])
        mul = nt.nodes.new("ShaderNodeMath"); mul.operation = "MULTIPLY"; mul.inputs[1].default_value = 0.5
        nt.links.new(add.outputs[0], mul.inputs[0]); nt.links.new(mul.outputs[0], r.inputs[0])
        nt.links.new(r.outputs[0], bsdf.inputs["Base Color"]); bsdf.inputs["Roughness"].default_value = rough
        bump(nt, bsdf, w.outputs["Fac"], 0.15)
    return node_mat(name, b)

def glass(name="glass"):
    def b(nt, bsdf, out):
        t = nt.nodes.new("ShaderNodeBsdfTransparent"); g = nt.nodes.new("ShaderNodeBsdfGlossy")
        g.inputs["Roughness"].default_value = 0.02; g.inputs["Color"].default_value = (0.8, 0.9, 0.9, 1)
        mx = nt.nodes.new("ShaderNodeMixShader"); mx.inputs[0].default_value = 0.07
        nt.links.new(t.outputs[0], mx.inputs[1]); nt.links.new(g.outputs[0], mx.inputs[2])
        nt.links.new(mx.outputs[0], out.inputs[0])
    return node_mat(name, b)

def water(name="water", col=(0.04, 0.32, 0.34, 1)):
    def b(nt, bsdf, out):
        bsdf.inputs["Base Color"].default_value = col
        bsdf.inputs["Roughness"].default_value = 0.015
        bsdf.inputs["Transmission Weight"].default_value = 1.0
        bsdf.inputs["IOR"].default_value = 1.33
        n = noise(nt, texcoord(nt, 1), 1.8, 3, 0.5)
        bump(nt, bsdf, n.outputs["Fac"], 0.02, 0.02)
    return node_mat(name, b)

def emissive(name, col, strength):
    def b(nt, bsdf, out):
        e = nt.nodes.new("ShaderNodeEmission"); e.inputs["Color"].default_value = col
        e.inputs["Strength"].default_value = strength; nt.links.new(e.outputs[0], out.inputs[0])
    return node_mat(name, b)

def fabric(name, col, rough=0.9):
    def b(nt, bsdf, out):
        bsdf.inputs["Base Color"].default_value = col; bsdf.inputs["Roughness"].default_value = rough
        bsdf.inputs["Sheen Weight"].default_value = 0.6; bsdf.inputs["Sheen Roughness"].default_value = 0.5
        n = noise(nt, texcoord(nt, 1), 300, 2, 0.5); bump(nt, bsdf, n.outputs["Fac"], 0.2, 0.004)
    return node_mat(name, b)

def box(x0, y0, z0, dx, dy, dz, mat, bevel=0.0, name="b"):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x0 + dx / 2, y0 + dy / 2, z0 + dz / 2))
    o = bpy.context.object; o.scale = (dx, dy, dz); o.name = name
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        bv = o.modifiers.new("bv", "BEVEL"); bv.width = bevel; bv.segments = 3; bv.limit_method = "ANGLE"
    o.data.materials.append(mat)
    return o

def cyl(x, y, z, r, h, mat, v=48, name="c"):
    bpy.ops.mesh.primitive_cylinder_add(vertices=v, radius=r, depth=h, location=(x, y, z + h / 2))
    o = bpy.context.object; o.name = name; o.data.materials.append(mat)
    bpy.ops.object.shade_smooth(); return o

def sphere(x, y, z, r, mat, sx=1, sy=1, sz=1, seg=32):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, radius=r, location=(x, y, z))
    o = bpy.context.object; o.scale = (sx, sy, sz); o.data.materials.append(mat)
    bpy.ops.object.shade_smooth(); return o

def cut(target, x0, y0, z0, dx, dy, dz):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x0 + dx / 2, y0 + dy / 2, z0 + dz / 2))
    c = bpy.context.object; c.scale = (dx, dy, dz); bpy.ops.object.transform_apply(scale=True)
    md = target.modifiers.new("cut", "BOOLEAN"); md.object = c; md.operation = "DIFFERENCE"; md.solver = "EXACT"
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.modifier_apply(modifier="cut")
    bpy.data.objects.remove(c, do_unlink=True)

def area(x, y, z, sx, sy, power, col=(1, 0.82, 0.6), rot=(0, 0, 0)):
    bpy.ops.object.light_add(type="AREA", location=(x, y, z), rotation=rot)
    l = bpy.context.object; l.data.size = sx; l.data.size_y = sy; l.data.energy = power; l.data.color = col
    l.data.cycles.is_caustics_light = False
    return l

def chair(x, y, face):
    for dx in (0.02, 0.43):
        for dy in (-0.2, 0.2):
            cyl(x + dx, y + dy, 0.42, 0.016, 0.45, M["dark"], 8)
    box(x - 0.01, y - 0.24, 0.86, 0.48, 0.48, 0.06, M["seat"], 0.02, "seat")
    back = y - 0.24 if face > 0 else y + 0.19
    for dx in (0.02, 0.43):
        cyl(x + dx, back + 0.025, 0.9, 0.016, 0.38, M["dark"], 8)
    box(x - 0.01, back, 1.12, 0.48, 0.05, 0.2, M["wood"], 0.022, "back")

LEAF = {}
def foliage(cx, cy, cz, rx, ry, rz, n, mat, size=0.11):
    key = (mat.name, size)
    if key not in LEAF:
        me = bpy.data.meshes.new("leafmesh")
        me.from_pydata([(-size, 0, 0), (0, -size * 0.38, size * 0.08), (size, 0, 0), (0, size * 0.38, size * 0.08)], [], [(0, 1, 2, 3)])
        me.materials.append(mat); LEAF[key] = me
    for i in range(n):
        while True:
            x, y, z = (random.uniform(-1, 1) for _ in range(3))
            if 0.12 < x * x + y * y + z * z < 1: break
        o = bpy.data.objects.new("lf", LEAF[key]); sc.collection.objects.link(o)
        o.location = (cx + x * rx, cy + y * ry, cz + z * rz)
        o.rotation_euler = (random.uniform(-1.1, 1.1), random.uniform(-1.1, 1.1), random.uniform(0, 6.28))

def limb(a, b, r, mat):
    d = Vector(b) - Vector(a)
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=r, radius2=r * 0.45, depth=d.length, location=Vector(a) + d / 2)
    o = bpy.context.object; o.rotation_euler = d.to_track_quat("Z", "Y").to_euler(); o.data.materials.append(mat)

def olive(x, y, s=1.0):
    bark = M["bark"]; leaf = M["leaf"]
    top = (x, y, 1.25 * s)
    limb((x, y, 0), top, 0.2 * s, bark)
    for i in range(6):
        a = i * 1.05 + random.random(); r = random.uniform(0.6, 1.1) * s
        end = (x + math.cos(a) * r, y + math.sin(a) * r, random.uniform(2.0, 2.9) * s)
        limb(top, end, 0.08 * s, bark)
        foliage(end[0], end[1], end[2] + 0.15, 0.85 * s, 0.85 * s, 0.6 * s, 750, leaf)

def setup_world(elev, rot, tint_density=1.0, night=0.0):
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
    nt = w.node_tree; nt.nodes.clear()
    sky = nt.nodes.new("ShaderNodeTexSky"); sky.sky_type = "NISHITA"
    sky.sun_elevation = math.radians(elev); sky.sun_rotation = math.radians(rot)
    sky.air_density = 1.0; sky.dust_density = 0.6 * tint_density; sky.sun_size = math.radians(0.9)
    sky.sun_intensity = 1.0
    bg = nt.nodes.new("ShaderNodeBackground"); bg.inputs["Strength"].default_value = 1.0 if not night else 0.35
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(sky.outputs[0], bg.inputs[0]); nt.links.new(bg.outputs[0], out.inputs[0])

# ---------------------------------------------------------------- materials
travertine = stone("travertine", (0.70, 0.58, 0.42, 1), (0.44, 0.34, 0.23, 1), 0.55, True)
limestone = stone("limestone", (0.66, 0.58, 0.46, 1), (0.46, 0.39, 0.30, 1), 0.7, False, 1.4)
plaster = plain("plaster", (0.84, 0.80, 0.72, 1), 0.85, bump_scale=0.05, spec=0.2)
plaster_w = plain("plaster_w", (0.90, 0.88, 0.83, 1), 0.88, bump_scale=0.04, spec=0.2)
conc = concrete("concrete", (0.46, 0.45, 0.43, 1), planks=True)
char = timber("char", (0.11, 0.08, 0.06, 1), (0.025, 0.02, 0.018, 1), 0.7)
oak = timber("oak", (0.56, 0.38, 0.22, 1), (0.34, 0.21, 0.11, 1), 0.42)
def _bronze(nt, bsdf, out):
    n = noise(nt, texcoord(nt, 1), 3.5, 9, 0.7)
    r = ramp(nt, [(0.35, (0.16, 0.10, 0.055, 1)), (0.7, (0.45, 0.32, 0.17, 1))])
    nt.links.new(n.outputs["Fac"], r.inputs[0]); nt.links.new(r.outputs[0], bsdf.inputs["Base Color"])
    bsdf.inputs["Metallic"].default_value = 1.0; bsdf.inputs["Roughness"].default_value = 0.38
    bump(nt, bsdf, noise(nt, texcoord(nt, 1), 90, 4).outputs["Fac"], 0.08)
bronze = node_mat("bronze", _bronze)
dark_metal = plain("dark_metal", (0.025, 0.025, 0.027, 1), 0.38, 1.0)
rammed = stone("rammed", (0.68, 0.45, 0.30, 1), (0.50, 0.30, 0.19, 1), 0.92, True, 0.7, 0.4)
pool_tile = plain("pool_tile", (0.55, 0.78, 0.77, 1), 0.2)
sand = stone("sand", (0.34, 0.25, 0.15, 1), (0.20, 0.14, 0.085, 1), 0.95, False, 0.25, 0.2)
grass_g = stone("gravel", (0.60, 0.55, 0.47, 1), (0.40, 0.37, 0.31, 1), 0.95, False, 0.6, 0.6)
bark = plain("bark", (0.14, 0.11, 0.09, 1), 0.9, bump_scale=0.3)
leaf = plain("leaf", (0.16, 0.22, 0.12, 1), 0.65, spec=0.4, sheen=0.4)
leaf2 = plain("leaf2", (0.30, 0.34, 0.20, 1), 0.7)
linen = fabric("linen", (0.80, 0.75, 0.66, 1))
boucle = fabric("boucle", (0.62, 0.55, 0.45, 1))
rust = fabric("rust", (0.45, 0.20, 0.10, 1), 0.85)
black_stone = plain("black_stone", (0.03, 0.03, 0.03, 1), 0.25)
white_ceramic = plain("ceramic", (0.9, 0.9, 0.88, 1), 0.2)
GL = glass(); WA = water(); lamp_warm = emissive("lamp", (1.0, 0.72, 0.4, 1), 14)
M["bark"] = bark; M["leaf"] = leaf; M["dark"] = dark_metal; M["seat"] = boucle; M["wood"] = oak

# ---------------------------------------------------------------- scene builders
def ground(mat, size=220, z=0):
    import bmesh
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=220, y_segments=220, size=size / 2)
    cn = bpy.data.textures.new("terr", "CLOUDS"); cn.noise_scale = 38; cn.noise_depth = 3
    for vt in bm.verts:
        x, y = vt.co.x, vt.co.y
        d = max(abs(x) / 1.0 - 34, abs(y + 2) - 30, 0)
        k = min(1.0, d / 50.0); k = k * k * (3 - 2 * k)
        far = min(1.0, max(0.0, (math.hypot(x, y) - 70) / 40.0))
        h = math.sin(x * 0.045 + 1.3) * math.cos(y * 0.05) + 0.5 * math.sin(x * 0.11 + y * 0.07) + 0.25 * math.sin(y * 0.19 - x * 0.13)
        vt.co.z = z + k * h * 3.2 + far * far * (6 + 5 * h)
    me = bpy.data.meshes.new("terrain"); bm.to_mesh(me); bm.free()
    g = bpy.data.objects.new("terrain", me); sc.collection.objects.link(g)
    for p in me.polygons: p.use_smooth = True
    me.materials.append(mat); return g

def villa(variant):
    setup_world(variant["elev"], variant["rot"], 1.0)
    ground(variant["ground"], 220, -0.02)
    cl, tn = variant["clad"], variant["trim"]
    # terrace plinth
    box(-14, -9, -0.5, 28, 14, 0.9, travertine, 0.02, "plinth")
    # pool
    pool = box(-9, -6.6, -1.2, 13.5, 3.2, 1.3, white_ceramic, 0, "poolbasin")
    box(-9.0, -6.6, -1.15, 13.5, 3.2, 0.05, pool_tile, 0, "poolfloor")
    bpy.ops.mesh.primitive_plane_add(size=1, location=(-2.25, -5.0, 0.28))
    wp = bpy.context.object; wp.scale = (13.3, 3.0, 1); wp.location.z = 0.33; wp.data.materials.append(WA)
    # cut pool through plinth: build plinth as 4 slabs instead
    for o in list(bpy.data.objects):
        if o.name.startswith("plinth"): bpy.data.objects.remove(o, do_unlink=True)
    box(-14, -9, -0.5, 28, 2.4, 0.9, travertine, 0.015, "plinthS")
    box(-14, -3.4, -0.5, 28, 8.4, 0.9, travertine, 0.015, "plinthN")
    box(-14, -6.6, -0.5, 5.0, 3.2, 0.9, travertine, 0.015, "plinthW")
    box(4.5, -6.6, -0.5, 9.5, 3.2, 0.9, travertine, 0.015, "plinthE")
    # ground floor volume (living)
    box(-9, 5.3, 0.4, 18, 0.5, 3.3, variant.get("inner", cl), 0.01, "backwall")
    box(-9, -2.4, 0.4, 0.5, 8.2, 3.3, cl, 0.01, "westwall")
    box(8.5, -2.4, 0.4, 0.5, 8.2, 3.3, cl, 0.01, "eastwall_a")
    # roof slab
    box(-11.5, -3.6, 3.7, 23.5, 12.0, 0.45, conc if variant.get("roof") == "conc" else tn, 0.01, "roof")
    # floor
    box(-9, -3.2, 0.38, 18.3, 9.2, 0.04, variant["floor"], 0, "floor")
    # glass wall with bronze frames (open section in middle)
    for i, x in enumerate([-8.4 + k * 3.0 for k in range(7)]):
        box(x, -3.45, 0.4, 0.07, 0.1, 3.3, bronze, 0, "mull")
    for (a, b) in [(-8.35, -2.35), (3.6, 8.5)]:
        box(a, -3.42, 0.42, b - a, 0.02, 3.26, GL, 0, "glass")
    box(-8.4, -3.45, 3.6, 17.0, 0.1, 0.1, bronze, 0, "head"); box(-8.4, -3.45, 0.4, 17.0, 0.1, 0.05, bronze, 0, "sill")
    # upper volume cantilevered
    up = box(-4.0, -2.0, 4.15, 11.0, 7.5, 3.0, cl, 0.012, "upper")
    cut(up, -1.5, -2.05, 5.0, 6.0, 0.7, 1.9)  # deep loggia
    box(-1.5, -1.9, 5.0, 6.0, 0.03, 1.9, GL, 0, "upperglass")
    for k in range(25):  # vertical slats on south face left part
        box(-3.9 + k * 0.1, -2.14, 4.2, 0.05, 0.12, 2.9, variant["slat"], 0, "slat") if False else None
    for k in range(34):
        x = -3.95 + k * 0.095
        if -1.55 < x < 4.55: continue
        box(x, -2.18, 4.2, 0.05, 0.18, 2.9, variant["slat"], 0, "slat")
    box(-4.0, -2.2, 4.15, 11.0, 0.03, 0.06, dark_metal, 0, "line")
    # entry/side wall + planter with olive
    box(-14, -3.4, 0.4, 5.0, 0.35, 2.4, cl, 0.01, "gardenwall")
    olive(-12, -0.5, 1.1); olive(11.2, -5.0, 1.0)
    # exterior furniture: loungers + low wall around pool
    for k in range(3):
        box(-6.0 + k * 2.1, -8.85, 0.4, 0.8, 1.9, 0.18, oak, 0.015, "lounger")
        box(-6.0 + k * 2.1, -8.85, 0.58, 0.8, 1.9, 0.1, linen, 0.04, "cushion")
    # pool edge coping
    box(-9.15, -6.8, 0.38, 13.8, 0.2, 0.06, travertine, 0, "coping")
    # interior: sofa group, rug, dining, fire wall
    box(-8.0, -1.8, 0.42, 16.0, 0.01, 0.0, plaster, 0, "dummy") if False else None
    box(-7.0, -1.4, 0.42, 6.8, 3.6, 0.012, boucle, 0.0, "rug")
    box(-6.9, -0.2, 0.42, 3.4, 1.0, 0.42, linen, 0.12, "sofa_base")
    box(-6.9, 0.55, 0.62, 3.4, 0.35, 0.65, linen, 0.12, "sofa_back")
    box(-6.9, -0.2, 0.62, 0.38, 1.0, 0.5, linen, 0.1, "sofa_arm"); box(-3.92, -0.2, 0.62, 0.38, 1.0, 0.5, linen, 0.1, "sofa_arm")
    box(-5.8, -1.6, 0.42, 1.5, 0.9, 0.34, black_stone, 0.03, "coffee")
    sphere(-2.6, -0.6, 0.64, 0.42, rust, 1, 1, 0.65, 24)  # pouf
    box(1.8, -0.9, 0.42, 4.2, 1.2, 0.72, oak, 0.02, "dtable")
    for k in range(5):
        chair(1.95 + k * 0.85, -1.65, 1); chair(1.95 + k * 0.85, 0.55, -1)
    box(5.0, 5.0, 0.42, 3.4, 0.28, 2.6, black_stone, 0.0, "fireplace")
    box(5.6, 4.72, 0.9, 2.2, 0.28, 0.45, lamp_warm, 0, "fire")
    # pendants
    for k in range(3):
        sphere(2.5 + k * 1.4, -0.3, 2.6, 0.22, white_ceramic, 1, 1, 0.9, 20)
        cyl(2.5 + k * 1.4, -0.3, 2.8, 0.008, 0.9, dark_metal, 6)
        area(2.5 + k * 1.4, -0.3, 2.5, 0.3, 0.3, 40, (1, 0.78, 0.55))
    for lx in (-6.0, -1.0, 4.5):
        area(lx, 1.6, 3.55, 2.2, 2.2, 90 * variant.get("lamps", 1), (1.0, 0.74, 0.48))
    area(1.0, 5.0, 1.8, 9.0, 0.25, 60, (1.0, 0.66, 0.35), (math.radians(-90), 0, 0))
    if variant.get("lamps", 1) > 1:
        for lx in (-5.0, 0.0, 5.0): area(lx, -2.6, 3.55, 1.5, 0.6, 160, (1.0, 0.62, 0.3))
    area(1.5, 1.0, 6.6, 3.0, 2.0, 60, (1.0, 0.72, 0.45))
    for bx in (-5.5, -4.6, -3.7, 2.0, 2.9):  # library niche
        box(bx, 5.18, 0.9, 0.55, 0.12, 0.9 + random.random() * 0.8, variant["trim"], 0.01, "niche")
    box(-6.0, 5.1, 0.42, 7.0, 0.22, 0.4, oak, 0.015, "bench")
    for k in range(120):
        box(-9.0 + k * 0.15, 5.24, 0.42, 0.06, 0.08, 3.25, oak, 0, "screen") if k > 88 else None
    box(-8.5, -3.2, 3.66, 17.0, 8.5, 0.04, plaster_w, 0, "ceiling")
    for bx, br, bh in [(2.4, 0.11, 0.34), (2.75, 0.17, 0.14), (4.6, 0.09, 0.46), (-5.3, 0.14, 0.1)]:
        by, bz = (-0.3, 1.14) if bx > 0 else (-1.15, 0.76)
        cyl(bx, by, bz, br, bh, white_ceramic if bh < 0.4 else rust, 32)
    if variant.get("arcade"):
        for ax in (12.6, -15.2):
            w = box(ax, -9.0, 0.4, 0.7, 15.0, 4.4, cl, 0, "arcade")
            for k in range(5):
                yy = -8.3 + k * 2.9
                cut(w, ax - 0.2, yy, 0.45, 1.1, 2.0, 2.2)
                bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=1.0, depth=1.1, location=(ax + 0.35, yy + 1.0, 2.65), rotation=(0, math.pi / 2, 0))
                c = bpy.context.object
                md = w.modifiers.new("a", "BOOLEAN"); md.object = c; md.operation = "DIFFERENCE"; md.solver = "EXACT"
                bpy.context.view_layer.objects.active = w; bpy.ops.object.modifier_apply(modifier="a")
                bpy.data.objects.remove(c, do_unlink=True)
    # wall niche art
    box(-8.45, -0.6, 1.2, 0.03, 1.8, 1.6, rust, 0, "art")
    box(-8.45, 1.0, 0.42, 0.9, 2.6, 0.02, travertine, 0, "dummy2") if False else None
    for k in range(4):  # stepping stones across the pool on the walk axis
        box(-1.9, -6.55 + k * 0.82, 0.3, 1.6, 0.6, 0.11, travertine, 0.012, "step")
    for k in range(160):
        x = random.uniform(-55, 55); y = random.uniform(-45, 55)
        if -18 < x < 18 and -13 < y < 9: continue
        r = random.uniform(0.25, 0.8)
        foliage(x, y, r * 0.45, r * 1.2, r * 1.2, r * 0.7, int(120 * r), leaf if k % 2 else leaf2, 0.09)
    for (cx, cy) in [(-20, 6), (-24, -2), (17, 8), (22, 2), (19, -16), (-9, 14), (3, 15), (-30, 14)]:
        cyl(cx, cy, 0, 0.22, 1.2, bark, 10)
        for rr, zz in [(0.8, 1.7), (0.85, 2.7), (0.75, 3.7), (0.6, 4.7), (0.42, 5.6), (0.22, 6.4)]:
            foliage(cx, cy, zz, rr, rr, 0.85, int(700 * rr) + 120, leaf)
    # soften sun spill: big warm bounce on terrace
    return variant

VARIANTS = {
    "villa": dict(elev=7.5, rot=128, ground=sand, clad=limestone, trim=travertine, slat=char, floor=travertine, roof="trav"),
    "residence": dict(elev=2.5, rot=50, ground=grass_g, clad=conc, trim=conc, slat=oak, floor=oak, roof="conc", lamps=3.2, exposure=-1.25),
    "sarai": dict(elev=13, rot=108, ground=sand, clad=rammed, trim=rammed, inner=rammed, slat=oak, floor=travertine, roof="conc", arcade=True, exposure=-2.55),
}

# ---------------------------------------------------------------- camera / shots
def camera(loc, look, lens=24, dof=None):
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam)
    cam.location = loc; cam.data.lens = lens; cam.data.sensor_width = 36
    d = Vector(look) - Vector(loc); cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    sc.camera = cam; return cam

SHOTS = {
  "hero": ((-12.0, -18.0, 3.4), (-0.8, -2.6, 2.0), 26),
  "pool": ((7.8, -7.6, 1.7), (-4.0, -3.9, 0.55), 22),
  "living": ((7.4, 4.0, 1.45), (-4.5, -0.8, 1.25), 18),
  "dining": ((-7.6, 3.8, 1.5), (4.0, -0.2, 1.15), 20),
  "terrace": ((11.5, -14.0, 3.2), (-2.0, -3.0, 2.0), 22),
  "detail": ((-4.2, -5.6, 1.0), (-2.0, -2.4, 1.1), 40),
}
WALK = [  # keyframes (loc, look) along one continuous path
  ((-18, -26, 7.5), (-2, -3, 2.2)),
  ((-12, -19, 2.4), (-1, -3, 1.9)),
  ((-4.5, -13, 1.7), (-1.0, -3, 1.6)),
  ((-1.2, -8.6, 1.6), (-1.0, -2, 1.5)),
  ((-1.1, -4.4, 1.55), (0.5, 2, 1.35)),
  ((-1.5, 0.2, 1.55), (4.0, 1.8, 1.15)),
  ((-1.4, 3.8, 1.6), (3.6, -1.8, 1.0)),
]
def walk_pose(t):
    n = len(WALK) - 1; f = min(t * n, n - 1e-6); i = int(f); u = f - i
    u = u * u * (3 - 2 * u)
    a, b = WALK[i], WALK[i + 1]
    lerp = lambda p, q: tuple(p[k] + (q[k] - p[k]) * u for k in range(3))
    return lerp(a[0], b[0]), lerp(a[1], b[1])

# ---------------------------------------------------------------- render
if A.scene == "swatch":
    setup_world(30, 0)
    bg = sc.world.node_tree.nodes["Background"]; bg.inputs["Strength"].default_value = 0.06
    mat = {"travertine": travertine, "rammed": rammed, "oak": oak, "concrete": conc, "bronze": bronze, "char": char}[A.shot]
    box(-4, -4, -0.3, 8, 8, 0.2, mat, 0, "base")
    if A.shot == "concrete":  # board marks: separate formwork boards with proud edges
        for k in range(14):
            box(-4, -1.6 + k * 0.24, -0.1, 8, 0.232, 0.1 + random.uniform(-0.012, 0.012), mat, 0.004, "board")
        for k in range(5):
            cyl(-1.0 + k * 0.5, 0.2, -0.04, 0.025, 0.055, dark_metal, 20)
    elif A.shot == "rammed":  # compacted lifts of differing earth
        tones = [(0.42, 0.22, 0.12, 1), (0.55, 0.33, 0.19, 1), (0.30, 0.16, 0.09, 1), (0.62, 0.43, 0.27, 1)]
        y = -1.6
        while y < 1.8:
            h = random.uniform(0.07, 0.24); t = tones[random.randrange(4)]
            box(-4, y, -0.1, 8, h, 0.1 + random.uniform(-0.01, 0.01), plain("lift", t, 0.95, bump_scale=1.0), 0.008, "lift")
            y += h
    elif A.shot in ("oak", "char"):
        for k in range(16):
            box(-4, -1.6 + k * 0.22, -0.1, 8, 0.2, 0.11, mat, 0.012, "plank")
    elif A.shot == "bronze":
        for k in range(9):
            box(-1.4 + k * 0.34, -3, -0.1, 0.2, 6, 0.14, mat, 0.05, "rail")
    else:  # stone tiles with open joints
        for i in range(-2, 3):
            for j in range(-3, 3):
                box(i * 0.9 - 0.45 + (j % 2) * 0.45, j * 0.5, -0.1, 0.885, 0.485, 0.11, mat, 0.008, "tile")
    bpy.ops.object.light_add(type="SUN", rotation=(math.radians(74), 0, math.radians(-42)))
    bpy.context.object.data.energy = 3.2; bpy.context.object.data.color = (1.0, 0.86, 0.66); bpy.context.object.data.angle = 0.02
    camera((-0.7, -1.3, 1.25), (0.1, 0.1, 0), 50)
    sc.render.engine = "CYCLES"; sc.cycles.samples = A.samples; sc.cycles.use_denoising = True
    sc.render.resolution_x = A.w; sc.render.resolution_y = A.h
    sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - High Contrast"; sc.view_settings.exposure = -1.3
    sc.render.filepath = A.out; bpy.ops.render.render(write_still=True); sys.exit(0)
v = VARIANTS[A.scene]
villa(v)
sun_fill = None
sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"
sc.cycles.samples = A.samples; sc.cycles.use_denoising = True
try: sc.cycles.denoiser = "OPENIMAGEDENOISE"
except Exception: pass
sc.cycles.max_bounces = 6; sc.cycles.glossy_bounces = 3; sc.cycles.transmission_bounces = 4; sc.cycles.diffuse_bounces = 4
sc.cycles.sample_clamp_indirect = 8; sc.cycles.use_adaptive_sampling = True; sc.cycles.adaptive_threshold = 0.02
sc.render.resolution_x = A.w; sc.render.resolution_y = A.h; sc.render.resolution_percentage = 100
sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - High Contrast"
sc.view_settings.exposure = v.get("exposure", -2.3)
sc.render.image_settings.file_format = "PNG"; sc.render.image_settings.color_depth = "8"
sc.render.film_transparent = False
cam = camera((0, -20, 2), (0, 0, 2), 22)
sc.cycles.use_adaptive_sampling = True
if A.walk:
    os.makedirs(A.out, exist_ok=True)
    for f in range(A.walk, A.end + 1):
        t = (f - 1) / max(1, A.end - 1); loc, look = walk_pose(t)
        cam.location = loc; cam.data.lens = 17 + 5 * (1 - abs(2 * t - 1)) * 0
        cam.rotation_euler = (Vector(look) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = os.path.join(A.out, f"f{f:03d}.png")
        if os.path.exists(sc.render.filepath): continue
        bpy.ops.render.render(write_still=True); print("FRAME", f, flush=True)
else:
    loc, look, lens = SHOTS[A.shot]
    cam.location = loc; cam.data.lens = lens
    cam.rotation_euler = (Vector(look) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = A.out; bpy.ops.render.render(write_still=True)
