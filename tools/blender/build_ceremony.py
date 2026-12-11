# 우승 시상식 그림을 Blender(Cycles)로 렌더한다 (화면 없이 실행).
#   blender.exe -b --factory-startup -P tools/blender/build_ceremony.py -- [samples]
# 결과: frontend/public/scenes/ceremony.webp (1600×700)
# 밤 경기장 안 시상대 위에 트로피, 불꽃·꽃가루·조명. 색은 금·흰색 중심 — 구단 색은 화면이 덧입힌다.
# 트로피 모양은 build_club.py의 리그 우승컵과 같은 단면이다.
import math
import os
import random
import sys
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'frontend', 'public', 'scenes')
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
SAMPLES = int(argv[0]) if argv else 64
random.seed(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.samples = SAMPLES
sc.cycles.use_denoising = True
sc.render.resolution_x = 1600
sc.render.resolution_y = 700
sc.render.image_settings.file_format = 'WEBP'
sc.render.image_settings.quality = 82
sc.view_settings.view_transform = 'AgX'
w = bpy.data.worlds.new('w')
w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.004, 0.006, 0.018, 1)
sc.world = w


def pm(name, color, rough=0.5, metal=0.0, emit=None, strength=0.0):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = strength
    return m


def put(o, m):
    o.data.materials.append(m)
    return o


def box(m, size, loc, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.scale = size
    return put(o, m)


def lathe(m, profile, loc, seg=48):
    import bmesh
    bm = bmesh.new()
    rings = [[bm.verts.new((r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg), z)) for i in range(seg)] for (r, z) in profile]
    for a, b in zip(rings, rings[1:]):
        for i in range(seg):
            j = (i + 1) % seg
            bm.faces.new((a[i], a[j], b[j], b[i])).smooth = True
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    me = bpy.data.meshes.new('lathe')
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new('lathe', me)
    bpy.context.collection.objects.link(o)
    o.location = loc
    return put(o, m)


gold = pm('gold', (1.0, 0.72, 0.28), 0.18, 1.0)
base = pm('base', (0.02, 0.02, 0.03), 0.35)
stage = pm('stage', (0.008, 0.008, 0.012), 0.25)
pitch = pm('pitch', (0.01, 0.04, 0.015), 0.9)
crowd = pm('crowd', (0.02, 0.02, 0.03), 0.9)
roofm = pm('roof', (0.015, 0.015, 0.02), 0.6)
lamp = pm('lamp', (1, 1, 1), 0.5, emit=(1.0, 0.97, 0.9), strength=40)
flash = pm('flash', (1, 1, 1), 0.5, emit=(1.0, 1.0, 1.0), strength=25)
spark = pm('spark', (1, 0.6, 0.2), 0.5, emit=(1.0, 0.55, 0.18), strength=9)
confw = pm('confw', (0.95, 0.95, 0.95), 0.6)
confg = pm('confg', (1.0, 0.75, 0.3), 0.3, 0.9)

# 잔디·시상대
box(pitch, (80, 60, 0.1), (0, 10, -0.05))
box(stage, (9, 4, 0.5), (0, 0, 0.25))
box(stage, (5, 3, 0.4), (0, 0.2, 0.7))
box(gold, (9.02, 0.05, 0.08), (0, -2.0, 0.46))
box(gold, (5.02, 0.05, 0.08), (0, -1.3, 0.86))
# 트로피 (리그 우승컵, 크게)
S = 3.2
prof = [(0.12, 0.0), (0.12, 0.05), (0.105, 0.06), (0.105, 0.11), (0.09, 0.12)]
lathe(base, [(r * S, z * S) for r, z in prof], (0, 0.2, 0.9))
cup = [(0.085, 0.12), (0.07, 0.13), (0.03, 0.16), (0.02, 0.22), (0.035, 0.25), (0.02, 0.27), (0.03, 0.30), (0.08, 0.33), (0.115, 0.38), (0.13, 0.45), (0.135, 0.52), (0.14, 0.54), (0.135, 0.55), (0.12, 0.555), (0.08, 0.60), (0.035, 0.62), (0.02, 0.64), (0.035, 0.66), (0.03, 0.69), (0.0001, 0.70)]
lathe(gold, [(r * S, z * S) for r, z in cup], (0, 0.2, 0.9))
for s in (-1, 1):
    bpy.ops.mesh.primitive_torus_add(major_radius=0.09 * S, minor_radius=0.012 * S, location=(s * 0.125 * S, 0.2, 0.9 + 0.44 * S), rotation=(math.pi / 2, 0, 0))
    o = bpy.context.active_object
    o.scale.x = 0.8
    bpy.ops.object.shade_smooth()
    put(o, gold)

# 뒤 스탠드: 관중 실루엣 층 + 지붕 + 조명탑
for i in range(7):
    box(crowd, (120, 2.0, 1.2), (0, 30 + i * 2.2, 1.0 + i * 1.3))
for k in range(900):
    x = random.uniform(-55, 55)
    row = random.randint(0, 6)
    m = flash if random.random() < 0.12 else crowd
    if m is crowd:
        continue
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.08, location=(x, 29.4 + row * 2.2, 2.0 + row * 1.3), segments=6, ring_count=4)
    put(bpy.context.active_object, m)
box(roofm, (130, 14, 0.4), (0, 40, 12.5))
for x in range(-60, 61, 6):
    box(lamp, (2.2, 0.3, 0.3), (x, 33.5, 12.0))

# 불꽃 기둥 (시상대 양옆)
for sx in (-1, 1):
    for k in range(140):
        h = random.uniform(0, 7)
        r = 0.25 + h * 0.06
        bpy.ops.mesh.primitive_ico_sphere_add(radius=random.uniform(0.015, 0.04), location=(sx * 6 + random.uniform(-r, r), 1 + random.uniform(-r, r), 0.5 + h), subdivisions=1)
        put(bpy.context.active_object, spark)
    box(base, (0.8, 0.8, 0.5), (sx * 6, 1, 0.25))

# 꽃가루
for k in range(420):
    x, y, z = random.uniform(-14, 14), random.uniform(-6, 14), random.uniform(0.4, 9)
    box(confg if random.random() < 0.45 else confw, (0.16, 0.08, 0.005), (x, y, z), (random.uniform(0, 3.1), random.uniform(0, 3.1), random.uniform(0, 3.1)))

# 금이 금처럼 보이도록 카메라 뒤 따뜻한 반사판 (화면 밖)
box(pm('refl', (1, 1, 1), 0.5, emit=(1.0, 0.85, 0.6), strength=3), (30, 0.2, 12), (0, -20, 5))
# 빛: 트로피 키 라이트·뒤 테두리·경기장 조명 느낌
for loc, rot, power, size, col in (
    ((-3, -6, 7), (math.radians(50), 0, math.radians(-25)), 1400, 3, (1.0, 0.92, 0.8)),
    ((4, 4, 6), (math.radians(-40), 0, math.radians(150)), 900, 2, (0.7, 0.8, 1.0)),
    ((0, 20, 14), (math.radians(-35), 0, 0), 6000, 30, (0.75, 0.82, 1.0)),
):
    bpy.ops.object.light_add(type='AREA', location=loc, rotation=rot)
    L = bpy.context.active_object
    L.data.energy, L.data.size, L.data.color = power, size, col
for sx in (-1, 1):
    bpy.ops.object.light_add(type='POINT', location=(sx * 6, 1, 3))
    L = bpy.context.active_object
    L.data.energy, L.data.color = 600, (1.0, 0.7, 0.35)

bpy.ops.object.camera_add(location=(0, -11.5, 2.2))
cam = bpy.context.active_object
bpy.ops.object.empty_add(location=(0, 0.2, 2.1))
c = cam.constraints.new('TRACK_TO')
c.target = bpy.context.active_object
c.track_axis = 'TRACK_NEGATIVE_Z'
c.up_axis = 'UP_Y'
cam.data.lens = 35
cam.data.dof.use_dof = True
cam.data.dof.focus_distance = 11.7
cam.data.dof.aperture_fstop = 2.0
sc.camera = cam
sc.render.filepath = os.path.join(OUT, 'ceremony.webp')
bpy.ops.render.render(write_still=True)
print('wrote', sc.render.filepath)
