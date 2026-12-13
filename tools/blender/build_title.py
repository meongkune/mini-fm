# 타이틀 화면 배경: 밤 경기장 안, 잔디 높이에서 본 관중석과 조명탑 (Blender Cycles, 화면 없이 실행)
#   blender.exe -b --factory-startup -P tools/blender/build_title.py -- [samples]
# 결과: frontend/public/scenes/title.webp (1600×1000) — 가운데 위쪽은 어둡게 비워 둬 로고·버튼이 얹힌다.
import math
import os
import random
import sys
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'frontend', 'public', 'scenes')
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
SAMPLES = int(argv[0]) if argv else 48
random.seed(3)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.samples = SAMPLES
sc.cycles.use_denoising = True
sc.render.resolution_x = 1600
sc.render.resolution_y = 1000
sc.render.image_settings.file_format = 'WEBP'
sc.render.image_settings.quality = 80
sc.view_settings.view_transform = 'AgX'
w = bpy.data.worlds.new('w')
w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.01, 0.012, 0.035, 1)
sc.world = w


def node_mat(name, build):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    build(m.node_tree, m.node_tree.nodes['Principled BSDF'])
    return m


def pm(name, color, rough=0.6, metal=0.0, emit=None, strength=0.0):
    def b(t, p):
        p.inputs['Base Color'].default_value = (*color, 1)
        p.inputs['Roughness'].default_value = rough
        p.inputs['Metallic'].default_value = metal
        if emit:
            p.inputs['Emission Color'].default_value = (*emit, 1)
            p.inputs['Emission Strength'].default_value = strength
    return node_mat(name, b)


def box(m, size, loc, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.scale = size
    o.data.materials.append(m)
    return o


# 잔디: 줄무늬 (x 방향 띠)
def grass(t, p):
    n = t.nodes
    tc = n.new('ShaderNodeTexCoord')
    sep = n.new('ShaderNodeSeparateXYZ')
    t.links.new(tc.outputs['Object'], sep.inputs[0])
    mul = n.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.inputs[1].default_value = 10
    t.links.new(sep.outputs['X'], mul.inputs[0])
    fl = n.new('ShaderNodeMath'); fl.operation = 'FLOOR'
    t.links.new(mul.outputs[0], fl.inputs[0])
    md = n.new('ShaderNodeMath'); md.operation = 'MODULO'; md.inputs[1].default_value = 2
    t.links.new(fl.outputs[0], md.inputs[0])
    mix = n.new('ShaderNodeMix'); mix.data_type = 'RGBA'
    mix.inputs[6].default_value = (0.022, 0.12, 0.03, 1)
    mix.inputs[7].default_value = (0.05, 0.26, 0.07, 1)
    t.links.new(md.outputs[0], mix.inputs[0])
    t.links.new(mix.outputs[2], p.inputs['Base Color'])
    p.inputs['Roughness'].default_value = 0.85


pitch = node_mat('grass', grass)
bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, 0))
g = bpy.context.active_object
g.scale = (110, 74, 1)
g.data.materials.append(pitch)
line = pm('line', (0.9, 0.9, 0.9), 0.6)
for (sx, sy, x, y) in ((105, 0.12, 0, 34), (105, 0.12, 0, -34), (0.12, 68, 52.5, 0), (0.12, 68, -52.5, 0), (0.12, 68, 0, 0)):
    box(line, (sx, sy, 0.02), (x, y, 0.01))
bpy.ops.mesh.primitive_torus_add(major_radius=9.15, minor_radius=0.06, location=(0, 0, 0.01))
bpy.context.active_object.scale.z = 0.1
bpy.context.active_object.data.materials.append(line)

# 관중석 재질: 노이즈로 관중 무늬 (어두운 옷 + 드문 밝은 점 = 휴대폰·플래시)
def crowd(t, p):
    n = t.nodes
    geo = n.new('ShaderNodeNewGeometry')  # 월드 좌표 — 상자 크기와 상관없이 사람 한 명 ≈ 0.6m 무늬
    cel = n.new('ShaderNodeTexVoronoi'); cel.inputs['Scale'].default_value = 1.6; cel.feature = 'F1'
    t.links.new(geo.outputs['Position'], cel.inputs['Vector'])
    ramp = n.new('ShaderNodeValToRGB')  # 칸마다 옷 색 하나 (어두운 옷이 많고 가끔 흰·빨강·파랑)
    cr = ramp.color_ramp
    cr.interpolation = 'CONSTANT'
    cr.elements[0].color = (0.02, 0.02, 0.03, 1)
    for pos, col in ((0.5, (0.07, 0.07, 0.09, 1)), (0.84, (0.45, 0.45, 0.47, 1)), (0.91, (0.3, 0.03, 0.03, 1)), (0.96, (0.03, 0.07, 0.3, 1))):
        e = cr.elements.new(pos); e.color = col
    t.links.new(cel.outputs['Color'], ramp.inputs[0])
    t.links.new(ramp.outputs[0], p.inputs['Base Color'])
    vor = n.new('ShaderNodeTexVoronoi'); vor.inputs['Scale'].default_value = 0.9
    t.links.new(geo.outputs['Position'], vor.inputs['Vector'])
    lt = n.new('ShaderNodeMath'); lt.operation = 'LESS_THAN'; lt.inputs[1].default_value = 0.05
    t.links.new(vor.outputs['Distance'], lt.inputs[0])
    mul = n.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.inputs[1].default_value = 6
    t.links.new(lt.outputs[0], mul.inputs[0])
    p.inputs['Emission Color'].default_value = (1, 0.95, 0.85, 1)
    t.links.new(mul.outputs[0], p.inputs['Emission Strength'])
    p.inputs['Roughness'].default_value = 0.9


crowdm = node_mat('crowd', crowd)
concrete = pm('concrete', (0.12, 0.12, 0.13), 0.9)
roofm = pm('roof', (0.03, 0.03, 0.04), 0.5, 0.6)
lamp = pm('lamp', (1, 1, 1), 0.3, emit=(1.0, 0.96, 0.88), strength=60)
board = pm('board', (0.05, 0.05, 0.1), 0.4, emit=(0.35, 0.45, 1.0), strength=2.5)


def stand(cx, cy, length, rot, rows=26):
    """경기장 가장자리(cx,cy)에서 바깥으로 올라가는 계단 관중석. rot: 바깥 방향 각도"""
    import mathutils
    R = mathutils.Matrix.Rotation(rot, 4, 'Z')
    for i in range(rows):
        d, h = 6 + i * 0.85, 0.6 + i * 0.5
        o = box(crowdm if i % 9 != 8 else concrete, (length, 0.85, 0.5), (0, 0, 0))
        off = R @ mathutils.Vector((0, d, h))
        o.location = (cx + off.x, cy + off.y, off.z)
        o.rotation_euler = (0, 0, rot)
    for k, (dd, hh, sz) in enumerate(((rows * 0.85 + 10, rows * 0.5 + 9, (length + 6, 18, 0.4)),)):
        o = box(roofm, sz, (0, 0, 0))
        off = R @ mathutils.Vector((0, dd, hh))
        o.location = (cx + off.x, cy + off.y, off.z)
        o.rotation_euler = (math.radians(-6), 0, rot)
        # 지붕 아래 조명 띠
        o2 = box(lamp, (length, 0.3, 0.15), (0, 0, 0))
        off = R @ mathutils.Vector((0, dd - 8.5, hh - 1.1))
        o2.location = (cx + off.x, cy + off.y, off.z)
        o2.rotation_euler = (0, 0, rot)
    # 광고판 (LED)
    o = box(board, (length, 0.2, 0.9), (0, 0, 0))
    off = R @ mathutils.Vector((0, 3.5, 0.45))
    o.location = (cx + off.x, cy + off.y, off.z)
    o.rotation_euler = (0, 0, rot)


stand(0, 34, 112, 0)               # 맞은편 메인 스탠드
stand(0, -34, 112, math.pi)        # 뒤 (카메라 뒤)
stand(52.5, 0, 74, -math.pi / 2)   # 오른쪽 골대 뒤
stand(-52.5, 0, 74, math.pi / 2)   # 왼쪽 골대 뒤

# 골대 (양 끝)
post = pm('post', (0.95, 0.95, 0.95), 0.3)
for sx in (-1, 1):
    for y in (-3.66, 3.66):
        box(post, (0.12, 0.12, 2.44), (sx * 52.5, y, 1.22))
    box(post, (0.12, 7.44, 0.12), (sx * 52.5, 0, 2.44))
# 페널티 박스
for sx in (-1, 1):
    box(line, (0.12, 40.3, 0.02), (sx * 36, 0, 0.01))
    for y in (-20.15, 20.15):
        box(line, (16.5, 0.12, 0.02), (sx * 44.25, y, 0.01))
# 조명탑 네 귀퉁이
steel = pm('steel', (0.2, 0.2, 0.22), 0.5, 0.8)
for sx in (-1, 1):
    for sy in (-1, 1):
        x, y = sx * 70, sy * 52
        bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=1.0, depth=55, location=(x, y, 27.5))
        bpy.context.active_object.data.materials.append(steel)
        hd = box(steel, (10, 1.2, 6), (x, y, 56))
        hd.rotation_euler = (0, 0, math.atan2(-y, -x) + math.pi / 2)
        for i in range(4):
            for j in range(3):
                lx = (i - 1.5) * 2.2
                v = hd.matrix_world @ __import__('mathutils').Vector((lx / 10, -0.55, (j - 1) * 0.28))
                bpy.ops.mesh.primitive_uv_sphere_add(radius=0.7, location=v, segments=10, ring_count=6)
                bpy.context.active_object.data.materials.append(lamp)
        bpy.ops.object.light_add(type='SPOT', location=(x * 0.95, y * 0.95, 54))
        L = bpy.context.active_object
        L.data.energy = 220_000
        L.data.spot_size = math.radians(55)
        L.data.color = (1.0, 0.96, 0.9)
        dirv = __import__('mathutils').Vector((-x * 0.8, -y * 0.8, -54))
        L.rotation_euler = dirv.to_track_quat('-Z', 'Y').to_euler()

# 공 (앞쪽 잔디 위)
bpy.ops.mesh.primitive_ico_sphere_add(radius=0.11, subdivisions=4, location=(-42.0, -0.4, 0.11))
bpy.ops.object.shade_smooth()
def ballm(t, p):
    n = t.nodes
    vor = n.new('ShaderNodeTexVoronoi'); vor.inputs['Scale'].default_value = 18
    ramp = n.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (0.02, 0.02, 0.02, 1)
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[1].position = 0.08
    ramp.color_ramp.elements[1].color = (0.9, 0.9, 0.9, 1)
    t.links.new(vor.outputs['Distance'], ramp.inputs[0])
    t.links.new(ramp.outputs[0], p.inputs['Base Color'])
    p.inputs['Roughness'].default_value = 0.35
bpy.context.active_object.data.materials.append(node_mat('ball', ballm))

# 카메라: 왼쪽 아래 코너 근처 잔디 높이, 메인 스탠드 쪽을 올려다봄
bpy.ops.object.camera_add(location=(-47.5, -1.2, 1.25))
cam = bpy.context.active_object
bpy.ops.object.empty_add(location=(10, 0, 7.5))
c = cam.constraints.new('TRACK_TO')
c.target = bpy.context.active_object
c.track_axis = 'TRACK_NEGATIVE_Z'
c.up_axis = 'UP_Y'
cam.data.lens = 26
cam.data.dof.use_dof = True
cam.data.dof.focus_distance = 5.6
cam.data.dof.aperture_fstop = 5.6
sc.camera = cam
sc.render.filepath = os.path.join(OUT, 'title.webp')
bpy.ops.render.render(write_still=True)
print('wrote', sc.render.filepath)
