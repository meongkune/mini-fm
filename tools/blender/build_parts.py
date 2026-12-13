# 홈구장 3D 부품 모델을 Blender로 만들어 .glb로 뽑는다 (화면 없이 실행).
#   "C:\Program Files\Blender Foundation\Blender 4.x\blender.exe" -b -P tools/blender/build_parts.py
# 결과: frontend/public/models/{seat,fan,floodlight,house,tree}.glb
# 규칙
#  - 단위는 m. Blender는 Z가 위, glTF로 뽑으면 Y가 위가 된다.
#  - '앞'(경기장 쪽/길 쪽)은 Blender −Y → glTF +Z. 관중·의자는 경기장을 보므로 Blender +Y(glTF −Z)를 본다.
#  - 재질 이름이 곧 역할: 게임이 이름으로 재질을 갈아 끼우고 구단 색·벽돌색을 칠한다.
#    seat / shirt, skin, hair / steel, lamp / brick, roof, trim, glass, door / trunk, leaf
import math
import os
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'frontend', 'public', 'models')
os.makedirs(OUT, exist_ok=True)

MATS = {}


def mat(name, rgb=(0.8, 0.8, 0.8)):
    if name not in MATS:
        m = bpy.data.materials.new(name)
        m.diffuse_color = (*rgb, 1)
        MATS[name] = m
    return MATS[name]


def reset():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    for b in (bpy.data.meshes, bpy.data.materials):
        for x in list(b):
            b.remove(x)
    MATS.clear()


def finish(o, m, smooth=False, bevel=0.0):
    o.data.materials.clear()
    o.data.materials.append(mat(m))
    if bevel:
        mod = o.modifiers.new('bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = 1
        mod.limit_method = 'ANGLE'
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
    return o


def box(m, size, loc, rot=(0, 0, 0), bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.scale = size
    return finish(o, m, bevel=bevel)


def cyl(m, r, depth, loc, rot=(0, 0, 0), verts=8, r2=None, smooth=True):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=depth, location=loc, rotation=rot)
    return finish(bpy.context.active_object, m, smooth=smooth)


def ball(m, r, loc, scale=(1, 1, 1), sub=2, smooth=True):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub, radius=r, location=loc)
    o = bpy.context.active_object
    o.scale = scale
    return finish(o, m, smooth=smooth)


def strut(m, a, b, r=0.08, verts=6):
    """a→b 를 잇는 가는 기둥"""
    ax, ay, az = a
    bx, by, bz = b
    dx, dy, dz = bx - ax, by - ay, bz - az
    L = math.sqrt(dx * dx + dy * dy + dz * dz)
    o = cyl(m, r, L, ((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), verts=verts, smooth=False)
    o.rotation_mode = 'QUATERNION'
    from mathutils import Vector
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(Vector((dx, dy, dz)).normalized())
    return o


def export(name):
    bpy.ops.object.select_all(action='SELECT')
    for o in bpy.context.selected_objects:
        bpy.context.view_layer.objects.active = o
        for mod in list(o.modifiers):
            bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_texcoords=False, export_normals=True, export_materials='EXPORT', export_yup=True)
    print('wrote', path, os.path.getsize(path), 'bytes')


# ── 의자: 플라스틱 버킷 의자 (폭 0.46m, 바닥이 원점) ──
reset()
box('seat', (0.46, 0.42, 0.06), (0, 0, 0.42), bevel=0.02)
box('seat', (0.46, 0.06, 0.40), (0, -0.21, 0.64), rot=(math.radians(-10), 0, 0), bevel=0.02)
box('seat', (0.06, 0.30, 0.10), (-0.22, -0.02, 0.49), bevel=0.01)
box('seat', (0.06, 0.30, 0.10), (0.22, -0.02, 0.49), bevel=0.01)
cyl('steel', 0.03, 0.40, (0, 0, 0.2), verts=6)
export('seat')

# ── 앉은 관중: 셔츠(구단 색) · 피부 · 머리 — 의자 위(원점=의자 바닥) ──
reset()
box('shirt', (0.42, 0.24, 0.50), (0, -0.04, 0.72), bevel=0.06)  # 몸통
box('shirt', (0.40, 0.42, 0.16), (0, 0.12, 0.50), bevel=0.05)  # 허벅지
for s in (-1, 1):
    strut('shirt', (s * 0.24, -0.02, 0.92), (s * 0.27, 0.10, 0.66), r=0.06)  # 윗팔
    strut('skin', (s * 0.27, 0.10, 0.66), (s * 0.16, 0.30, 0.62), r=0.05)  # 아랫팔
    strut('hair', (s * 0.10, 0.32, 0.46), (s * 0.10, 0.36, 0.05), r=0.065)  # 다리(바지)
cyl('skin', 0.06, 0.08, (0, -0.04, 1.01), verts=8)  # 목
ball('skin', 0.115, (0, -0.03, 1.13), scale=(0.9, 1.0, 1.1), sub=1)  # 머리
ball('hair', 0.12, (0, -0.06, 1.18), scale=(0.95, 1.0, 0.75), sub=1)  # 머리카락
export('fan')

# ── 조명탑: 4개 다리 철골 + 가새 + 기울어진 램프 판 (높이 46m, 램프는 Blender −Y(경기장 쪽)를 본다) ──
reset()
H = 44.0
legs = []
for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
    legs.append([(sx * (1.6 - 1.15 * z / H), sy * (1.6 - 1.15 * z / H), z) for z in [0.0, H]])
for (a, b) in legs:
    strut('steel', a, b, r=0.16, verts=6)
lv = 9
for i in range(lv):
    z0 = H * i / lv
    z1 = H * (i + 1) / lv
    w0 = 1.6 - 1.15 * z0 / H
    w1 = 1.6 - 1.15 * z1 / H
    pts0 = [(-w0, -w0, z0), (w0, -w0, z0), (w0, w0, z0), (-w0, w0, z0)]
    pts1 = [(-w1, -w1, z1), (w1, -w1, z1), (w1, w1, z1), (-w1, w1, z1)]
    for k in range(4):
        strut('steel', pts0[k], pts1[(k + 1) % 4], r=0.06)  # 대각 가새
        strut('steel', pts1[k], pts1[(k + 1) % 4], r=0.06)  # 가로대
# 머리: 기울어진 틀 + 램프 32개
tilt = math.radians(28)
hz = H + 2.6
box('steel', (9.0, 0.5, 5.2), (0, -0.6, hz), rot=(tilt, 0, 0), bevel=0.05)
for row in range(4):
    for col in range(8):
        x = -3.5 + col
        zl = -1.5 + row
        y = -0.6 - 0.32 - zl * math.sin(tilt)
        z = hz + zl * math.cos(tilt)
        cyl('lamp', 0.42, 0.18, (x, y, z), rot=(math.pi / 2 + tilt, 0, 0), verts=12)
strut('steel', (0, 0, H - 0.5), (0, -0.6, hz - 1.0), r=0.25)
box('steel', (3.6, 3.6, 0.4), (0, 0, 0.2))  # 기초
export('floodlight')

# ── 연립주택 한 칸: 폭 6m · 깊이 9m · 벽 6m + 박공지붕 3.2m, 앞(길 쪽)은 Blender −Y ──
reset()
W, D, WH, RH = 6.0, 9.0, 6.0, 3.2
box('brick', (W, D, WH), (0, 0, WH / 2))
# 박공지붕 (용마루가 X 방향) — 직접 메시로
import bmesh
me = bpy.data.meshes.new('roof')
bm = bmesh.new()
o = 0.35  # 처마 내밈
v = [bm.verts.new(p) for p in [(-W / 2, -D / 2 - o, WH - 0.15), (W / 2, -D / 2 - o, WH - 0.15), (W / 2, 0, WH + RH), (-W / 2, 0, WH + RH), (-W / 2, D / 2 + o, WH - 0.15), (W / 2, D / 2 + o, WH - 0.15)]]
bm.faces.new([v[0], v[1], v[2], v[3]])
bm.faces.new([v[3], v[2], v[5], v[4]])
bm.to_mesh(me)
bm.free()
ro = bpy.data.objects.new('roof', me)
bpy.context.collection.objects.link(ro)
mod = ro.modifiers.new('solid', 'SOLIDIFY')
mod.thickness = 0.18
finish(ro, 'roof')
# 박공 벽 (양 옆 삼각형) — 이웃집과 붙으니 벽돌
for sx in (-1, 1):
    me = bpy.data.meshes.new('gable')
    bm = bmesh.new()
    vv = [bm.verts.new(p) for p in [(sx * W / 2 * 0.999, -D / 2, WH), (sx * W / 2 * 0.999, D / 2, WH), (sx * W / 2 * 0.999, 0, WH + RH - 0.1)]]
    bm.faces.new(vv if sx > 0 else vv[::-1])
    bm.to_mesh(me)
    bm.free()
    g = bpy.data.objects.new('gable', me)
    bpy.context.collection.objects.link(g)
    finish(g, 'brick')
# 굴뚝
box('brick', (0.9, 1.6, 2.2), (W / 2 - 0.45, 0.4, WH + RH - 0.2))
box('trim', (1.0, 1.7, 0.15), (W / 2 - 0.45, 0.4, WH + RH + 0.95))
for cx in (-0.2, 0.2):
    cyl('roof', 0.1, 0.45, (W / 2 - 0.45 + cx, 0.4, WH + RH + 1.2), verts=8)
# 앞면 (y = -D/2): 1층 돌출창(베이) + 문, 2층 창 2개
f = -D / 2
box('brick', (2.6, 0.9, 2.9), (-1.2, f - 0.45, 1.45))
for wx in (-2.2, -1.2, -0.2):
    box('glass', (0.7, 0.06, 1.6), (wx, f - 0.92, 1.6))
box('trim', (2.8, 1.1, 0.18), (-1.2, f - 0.45, 3.0))  # 베이 지붕 테
box('roof', (2.7, 1.0, 0.35), (-1.2, f - 0.48, 3.25), rot=(math.radians(-14), 0, 0))
box('door', (1.0, 0.12, 2.2), (1.7, f - 0.04, 1.1))
box('trim', (1.3, 0.16, 0.2), (1.7, f - 0.06, 2.3))
box('trim', (1.4, 0.6, 0.18), (1.7, f - 0.3, 0.09))  # 계단
for wx in (-1.3, 1.5):
    box('glass', (1.1, 0.06, 1.5), (wx, f - 0.02, 4.4))
    box('trim', (1.35, 0.2, 0.14), (wx, f - 0.06, 3.58))  # 창턱
    box('trim', (1.3, 0.14, 0.2), (wx, f - 0.05, 5.22))  # 인방
# 뒷면 (y = +D/2): 단순한 창 3개 + 뒷문
b = D / 2
for wx, wz in ((-1.5, 4.4), (1.5, 4.4), (-1.5, 1.7)):
    box('glass', (1.0, 0.06, 1.3), (wx, b + 0.02, wz))
box('door', (0.9, 0.08, 2.1), (1.6, b + 0.02, 1.05))
# 담장 (앞마당)
box('brick', (W, 0.25, 0.8), (0, f - 1.9, 0.4))
export('house')

# ── 나무: 줄기 + 잎 덩어리 몇 개 (높이 약 8m) ──
reset()
cyl('trunk', 0.22, 3.6, (0, 0, 1.8), verts=7, r2=0.16)
strut('trunk', (0, 0, 3.0), (0.8, 0.3, 4.4), r=0.1)
strut('trunk', (0, 0, 3.2), (-0.7, -0.2, 4.6), r=0.1)
for (x, y, z, r) in ((0, 0, 5.4, 2.1), (1.1, 0.4, 4.6, 1.5), (-1.0, -0.3, 4.8, 1.6), (0.2, -0.9, 4.4, 1.3), (-0.2, 0.9, 6.2, 1.3)):
    ball('leaf', r, (x, y, z), sub=1, smooth=False)
export('tree')
print('done')
