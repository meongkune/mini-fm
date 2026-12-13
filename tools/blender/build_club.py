# 구단 전시실 부품(트로피 3종 · 진열장 · 유니폼)을 Blender로 만들어 .glb로 뽑는다 (화면 없이 실행).
#   blender.exe -b --factory-startup -P tools/blender/build_club.py
# 결과: frontend/public/models/club.glb — 객체 이름: trophy_league, trophy_cup, trophy_euro, cabinet, shirt
# 단위 m, 원점은 바닥 가운데. 앞(보는 쪽)은 Blender −Y → glTF +Z.
# 재질 이름이 역할: gold · silver · base(받침) · wood · glass · light · metal · shirt · trim
import math
import os
import bpy
import bmesh
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'frontend', 'public', 'models')
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
MATS = {}


def mat(n):
    if n not in MATS:
        MATS[n] = bpy.data.materials.new(n)
    return MATS[n]


class Part:
    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.mats = []
        self.smooth = set()

    def mi(self, m):
        if m not in self.mats:
            self.mats.append(m)
        return self.mats.index(m)

    def lathe(self, m, profile, seg=40, center=(0, 0), smooth=True):
        """(반지름, 높이) 단면을 Z축으로 돌린다"""
        k = self.mi(m)
        cx, cy = center
        rings = []
        for (r, z) in profile:
            rings.append([self.bm.verts.new((cx + r * math.cos(2 * math.pi * i / seg), cy + r * math.sin(2 * math.pi * i / seg), z)) for i in range(seg)])
        for a, b in zip(rings, rings[1:]):
            for i in range(seg):
                j = (i + 1) % seg
                f = self.bm.faces.new((a[i], a[j], b[j], b[i]))
                f.material_index = k
                f.smooth = smooth
        for ring, flip in ((rings[0], True), (rings[-1], False)):
            f = self.bm.faces.new(ring[::-1] if flip else ring)
            f.material_index = k

    def tube(self, m, pts, r=0.01, verts=10):
        """점들을 잇는 굵은 줄 (손잡이)"""
        k = self.mi(m)
        prev = None
        for a, b in zip(pts, pts[1:]):
            A, B = Vector(a), Vector(b)
            d = (B - A)
            q = Vector((0, 0, 1)).rotation_difference(d.normalized())
            ring = [Vector((r * math.cos(2 * math.pi * i / verts), r * math.sin(2 * math.pi * i / verts), 0)) for i in range(verts)]
            lo = prev or [self.bm.verts.new(A + q @ p) for p in ring]
            hi = [self.bm.verts.new(B + q @ p) for p in ring]
            for i in range(verts):
                j = (i + 1) % verts
                f = self.bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
                f.material_index = k
                f.smooth = True
            prev = hi

    def box(self, m, c, s):
        k = self.mi(m)
        cx, cy, cz = c
        sx, sy, sz = s[0] / 2, s[1] / 2, s[2] / 2
        v = [self.bm.verts.new((cx + dx * sx, cy + dy * sy, cz + dz * sz)) for dx in (-1, 1) for dy in (-1, 1) for dz in (-1, 1)]
        for idx in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
            f = self.bm.faces.new([v[i] for i in idx])
            f.material_index = k

    def done(self, bevel=0.0):
        me = bpy.data.meshes.new(self.name)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.to_mesh(me)
        self.bm.free()
        for m in self.mats:
            me.materials.append(mat(m))
        o = bpy.data.objects.new(self.name, me)
        bpy.context.collection.objects.link(o)
        if bevel:
            md = o.modifiers.new('b', 'BEVEL')
            md.width = bevel
            md.segments = 3
            md.limit_method = 'ANGLE'
            md.angle_limit = math.radians(40)
        return o


def arc(cx, cz, rx, rz, a0, a1, n=14, y=0.0):
    return [(cx + rx * math.cos(a0 + (a1 - a0) * i / n), y, cz + rz * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]


# ── 리그 우승컵: 뚜껑과 꼭지가 있는 키 큰 컵 ──
p = Part('trophy_league')
p.lathe('base', [(0.12, 0.0), (0.12, 0.05), (0.105, 0.06), (0.105, 0.11), (0.09, 0.12)])
p.lathe('gold', [(0.085, 0.12), (0.07, 0.13), (0.03, 0.16), (0.02, 0.22), (0.035, 0.25), (0.02, 0.27), (0.03, 0.30), (0.08, 0.33), (0.115, 0.38), (0.13, 0.45), (0.135, 0.52), (0.14, 0.54), (0.135, 0.55), (0.12, 0.555), (0.08, 0.60), (0.035, 0.62), (0.02, 0.64), (0.035, 0.66), (0.03, 0.69), (0.0001, 0.70)])
for s in (-1, 1):
    p.tube('gold', [(s * x, y, z) for (x, y, z) in arc(0.125, 0.44, 0.075, 0.09, -math.pi / 2, math.pi / 2)], r=0.011)
p.done()

# ── 컵 대회: 넓은 그릇에 손잡이 둘 ──
p = Part('trophy_cup')
p.lathe('base', [(0.11, 0.0), (0.11, 0.04), (0.095, 0.05), (0.095, 0.09), (0.08, 0.10)])
p.lathe('gold', [(0.075, 0.10), (0.05, 0.115), (0.022, 0.14), (0.018, 0.20), (0.03, 0.22), (0.06, 0.235), (0.12, 0.27), (0.155, 0.33), (0.165, 0.40), (0.17, 0.41), (0.16, 0.412), (0.15, 0.39), (0.11, 0.30), (0.05, 0.26), (0.0001, 0.255)])
for s in (-1, 1):
    p.tube('gold', [(s * x, y, z) for (x, y, z) in arc(0.15, 0.33, 0.085, 0.07, -math.pi / 2.2, math.pi / 2.2)], r=0.012)
p.done()

# ── 대항전: 가늘고 키 큰 몸통에 큰 귀 손잡이 (은색) ──
p = Part('trophy_euro')
p.lathe('base', [(0.10, 0.0), (0.10, 0.03), (0.085, 0.04)])
p.lathe('silver', [(0.085, 0.04), (0.075, 0.05), (0.04, 0.10), (0.03, 0.16), (0.035, 0.22), (0.06, 0.30), (0.09, 0.42), (0.105, 0.54), (0.11, 0.64), (0.115, 0.66), (0.105, 0.662), (0.095, 0.62), (0.05, 0.36), (0.0001, 0.34)])
for s in (-1, 1):
    p.tube('silver', [(s * x, y, z) for (x, y, z) in arc(0.09, 0.47, 0.13, 0.17, -math.pi / 2, math.pi / 2, n=18)], r=0.012)
p.done()

# ── 진열장: 폭 2.6 · 높이 1.9 · 깊이 0.45, 유리 선반 2단 + 바닥단, 위에 조명 띠 ──
p = Part('cabinet')
W, H, D = 2.6, 1.9, 0.45
p.box('wood', (0, D / 2 - 0.02, H / 2), (W, 0.04, H))  # 뒤판
for s in (-1, 1):
    p.box('wood', (s * (W / 2 - 0.03), 0, H / 2), (0.06, D, H))
p.box('wood', (0, 0, H - 0.04), (W, D, 0.08))
p.box('wood', (0, 0, 0.09), (W, D, 0.18))  # 바닥 받침
p.box('wood', (0, -D / 2 - 0.02, 0.09), (W + 0.06, 0.06, 0.2))
for z in (0.78, 1.34):
    p.box('glass', (0, 0, z), (W - 0.12, D - 0.06, 0.02))
    for s in (-1, 1):
        p.box('metal', (s * (W / 2 - 0.07), 0, z - 0.02), (0.03, D - 0.08, 0.02))
p.box('light', (0, -D / 2 + 0.06, H - 0.09), (W - 0.2, 0.05, 0.02))
p.done(bevel=0.008)

# ── 유니폼: 앞에서 본 셔츠 윤곽을 두께 있게 (옷걸이에 걸린 모양), 원점은 밑단 가운데 ──
p = Part('shirt')
half = [(0.0, 0.0), (0.25, 0.0), (0.265, 0.2), (0.255, 0.43), (0.40, 0.33), (0.475, 0.455), (0.30, 0.655), (0.15, 0.72), (0.085, 0.735), (0.05, 0.69), (0.0, 0.67)]
outline = half + [(-x, z) for (x, z) in half[-2:0:-1]]
T = 0.07
k = p.mi('shirt')
front = [p.bm.verts.new((x, -T, z)) for (x, z) in outline]
back = [p.bm.verts.new((x, T, z)) for (x, z) in outline]
f = p.bm.faces.new(front); f.material_index = k
f = p.bm.faces.new(back[::-1]); f.material_index = k
n = len(outline)
for i in range(n):
    j = (i + 1) % n
    f = p.bm.faces.new((front[i], back[i], back[j], front[j])); f.material_index = k
# 깃(목둘레) + 소매 끝단
p.tube('trim', [(-0.085, 0, 0.735), (-0.05, -0.05, 0.69), (0.0, -0.075, 0.67), (0.05, -0.05, 0.69), (0.085, 0, 0.735), (0.05, 0.05, 0.725), (0.0, 0.07, 0.72), (-0.05, 0.05, 0.725), (-0.085, 0, 0.735)], r=0.018)
for s in (-1, 1):
    p.tube('trim', [(s * 0.40, -T - 0.004, 0.33), (s * 0.475, -T - 0.004, 0.455), (s * 0.475, T + 0.004, 0.455), (s * 0.40, T + 0.004, 0.33), (s * 0.40, -T - 0.004, 0.33)], r=0.014)
# 옷걸이
p.tube('metal', [(-0.3, 0, 0.66), (0.0, 0, 0.75), (0.3, 0, 0.66)], r=0.008)
p.tube('metal', [(0, 0, 0.75), (0, 0, 0.82), (0.03, 0, 0.85), (0.05, 0, 0.82)], r=0.006)
p.done(bevel=0.03)

for o in bpy.data.objects:
    bpy.context.view_layer.objects.active = o
    for md in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=md.name)
bpy.ops.object.select_all(action='SELECT')
path = os.path.join(OUT, 'club.glb')
bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_texcoords=False, export_normals=True, export_materials='EXPORT', export_yup=True)
print('wrote', path, os.path.getsize(path), 'bytes')
