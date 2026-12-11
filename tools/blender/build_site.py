# 구장 공사 현장 부품(타워 크레인·비계)을 Blender로 만들어 .glb로 뽑는다 (화면 없이 실행).
#   blender.exe -b --factory-startup -P tools/blender/build_site.py
# 결과: frontend/public/models/site.glb — 객체 이름
#   mast : 크레인 기둥 한 마디 (높이 4, 폭 1.8 격자). 게임이 높이만큼 쌓는다.
#   top  : 크레인 머리 (회전부·운전실·앞 지브 32·뒤 지브·균형추·꼭대기 탑·줄). 원점은 기둥 꼭대기 가운데, 지브는 −Y(glTF +Z) 쪽.
#   base : 크레인 받침 (콘크리트 기초·발판)
#   scaf : 비계 한 칸 (폭 8 · 높이 4 · 깊이 1.2) — 기둥·가로대·발판·난간·그물. 원점은 바닥 가운데, 앞이 −Y.
# 재질 이름: crane(노랑 철골) · steel(회색 관) · plank(나무 발판) · net(그물, 반투명) · weight(균형추) · concrete · glass · cable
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

    def mi(self, m):
        if m not in self.mats:
            self.mats.append(m)
        return self.mats.index(m)

    def box(self, m, c, s):
        k = self.mi(m)
        cx, cy, cz = c
        sx, sy, sz = s[0] / 2, s[1] / 2, s[2] / 2
        v = [self.bm.verts.new((cx + dx * sx, cy + dy * sy, cz + dz * sz)) for dx in (-1, 1) for dy in (-1, 1) for dz in (-1, 1)]
        for idx in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
            f = self.bm.faces.new([v[i] for i in idx])
            f.material_index = k

    def rod(self, m, a, b, r=0.05, verts=6):
        """a→b 굵기 r 막대 (각진 관)"""
        k = self.mi(m)
        A, B = Vector(a), Vector(b)
        d = B - A
        if d.length < 1e-6:
            return
        q = Vector((0, 0, 1)).rotation_difference(d.normalized())
        ring = [Vector((r * math.cos(2 * math.pi * i / verts), r * math.sin(2 * math.pi * i / verts), 0)) for i in range(verts)]
        lo = [self.bm.verts.new(A + q @ p) for p in ring]
        hi = [self.bm.verts.new(B + q @ p) for p in ring]
        for i in range(verts):
            j = (i + 1) % verts
            f = self.bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
            f.material_index = k
        f = self.bm.faces.new(lo[::-1]); f.material_index = k
        f = self.bm.faces.new(hi); f.material_index = k

    def quad(self, m, pts):
        k = self.mi(m)
        f = self.bm.faces.new([self.bm.verts.new(p) for p in pts])
        f.material_index = k
        # 뒤에서도 보이게 반대면
        f2 = self.bm.faces.new([self.bm.verts.new(p) for p in pts[::-1]])
        f2.material_index = k

    def done(self):
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        for m in self.mats:
            me.materials.append(mat(m))
        o = bpy.data.objects.new(self.name, me)
        bpy.context.collection.objects.link(o)
        return o


def lattice(p, m, x0, x1, y0, y1, z0, z1, r=0.07, diag='z'):
    """사각 단면 격자 보: 네 모서리 관 + 마디마다 지그재그 대각선. diag는 긴 방향 축"""
    if diag == 'z':
        corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
        for (x, y) in corners:
            p.rod(m, (x, y, z0), (x, y, z1), r)
        n = max(1, round((z1 - z0) / 2))
        for i in range(n):
            za, zb = z0 + (z1 - z0) * i / n, z0 + (z1 - z0) * (i + 1) / n
            for a, b in zip(corners, corners[1:] + corners[:1]):
                p.rod(m, (a[0], a[1], za), (b[0], b[1], zb), r * 0.6)
                p.rod(m, (a[0], a[1], za), (b[0], b[1], za), r * 0.6)
    else:  # 'y' — 지브처럼 옆으로 긴 삼각 단면
        top = ((x0 + x1) / 2, z1)
        bots = [(x0, z0), (x1, z0)]
        for (x, z) in bots + [top]:
            p.rod(m, (x, y0, z), (x, y1, z), r)
        n = max(1, round(abs(y1 - y0) / 2))
        for i in range(n + 1):
            ya = y0 + (y1 - y0) * i / n
            p.rod(m, (x0, ya, z0), (x1, ya, z0), r * 0.6)
            if i < n:
                yb = y0 + (y1 - y0) * (i + 1) / n
                for (x, z) in bots:
                    p.rod(m, (x, ya, z), (top[0], yb, top[1]), r * 0.6)


# ── 크레인 기둥 한 마디 ──
p = Part('mast')
lattice(p, 'crane', -0.9, 0.9, -0.9, 0.9, 0, 4, r=0.08)
p.done()

# ── 크레인 받침 ──
p = Part('base')
p.box('concrete', (0, 0, 0.4), (5, 5, 0.8))
for sx in (-1, 1):
    p.box('crane', (sx * 1.6, 0, 0.95), (0.4, 4, 0.3))
    p.box('crane', (0, sx * 1.6, 0.95), (4, 0.4, 0.3))
p.done()

# ── 크레인 머리 ──
p = Part('top')
p.box('crane', (0, 0, 0.4), (2.4, 2.4, 0.8))  # 회전 링
p.box('glass', (1.35, -0.6, 1.4), (1.5, 1.6, 1.6))  # 운전실
p.box('crane', (1.35, -0.6, 2.3), (1.6, 1.7, 0.15))
lattice(p, 'crane', -0.7, 0.7, -0.7, 0.7, 0.8, 7.5, r=0.08)  # 꼭대기 탑
lattice(p, 'crane', -0.75, 0.75, -1.0, -33, 0.8, 2.3, r=0.08, diag='y')  # 앞 지브 (−Y)
lattice(p, 'crane', -0.9, 0.9, 1.0, 11, 0.8, 1.8, r=0.08, diag='y')  # 뒤 지브
p.box('crane', (0, 6, 1.0), (2.0, 10, 0.12))  # 뒤 지브 발판
for i, y in enumerate((8.6, 9.6, 10.6)):
    p.box('weight', (0, y, 0.3), (2.2, 0.9, 1.4))  # 균형추
p.rod('cable', (0, 0, 7.5), (0, -20, 2.3), 0.035)  # 지브를 잡는 줄
p.rod('cable', (0, 0, 7.5), (0, -32, 2.3), 0.035)
p.rod('cable', (0, 0, 7.5), (0, 10.5, 1.8), 0.035)
# 트롤리와 갈고리
p.box('crane', (0, -22, 0.6), (1.4, 1.6, 0.4))
p.rod('cable', (-0.2, -22, 0.4), (-0.2, -22, -12), 0.025)
p.rod('cable', (0.2, -22, 0.4), (0.2, -22, -12), 0.025)
p.box('weight', (0, -22, -12.4), (0.8, 0.5, 0.8))
p.done()

# ── 비계 한 칸 (폭 8, 높이 4, 깊이 1.2) ──
p = Part('scaf')
W, H, D = 8.0, 4.0, 1.2
xs = [-W / 2 + W * i / 4 for i in range(5)]
for x in xs:
    for y in (-D / 2, D / 2):
        p.rod('steel', (x, y, 0), (x, y, H), 0.045)
for z in (0.05, 2.0, 3.95):
    for y in (-D / 2, D / 2):
        p.rod('steel', (-W / 2, y, z), (W / 2, y, z), 0.04)
    for x in xs:
        p.rod('steel', (x, -D / 2, z), (x, D / 2, z), 0.035)
# 앞면 대각 버팀
for i in range(4):
    a, b = xs[i], xs[i + 1]
    p.rod('steel', (a, -D / 2, 0.05), (b, -D / 2, 3.95) if i % 2 == 0 else (b, -D / 2, 0.05), 0.03)
    if i % 2:
        p.rod('steel', (a, -D / 2, 3.95), (b, -D / 2, 0.05), 0.03)
# 발판 두 단과 앞 난간
for z in (2.0, 3.95):
    p.box('plank', (0, 0, z + 0.04), (W - 0.05, D - 0.1, 0.06))
    p.rod('steel', (-W / 2, -D / 2, z + 1.0), (W / 2, -D / 2, z + 1.0), 0.03)
# 앞 그물
p.quad('net', [(-W / 2, -D / 2 - 0.05, 0), (W / 2, -D / 2 - 0.05, 0), (W / 2, -D / 2 - 0.05, H), (-W / 2, -D / 2 - 0.05, H)])
p.done()

bpy.ops.object.select_all(action='SELECT')
path = os.path.join(OUT, 'site.glb')
bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_texcoords=False, export_normals=True, export_materials='EXPORT', export_yup=True)
print('wrote', path, os.path.getsize(path), 'bytes')
