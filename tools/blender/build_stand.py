# 홈구장 스탠드·외벽·지붕 모듈을 Blender로 만들어 .glb로 뽑는다 (화면 없이 실행).
#   blender.exe -b --factory-startup -P tools/blender/build_stand.py
# 결과: frontend/public/models/stand.glb — 객체(모듈) 이름마다 따로:
#   tier0, tier0_vom(출입구 있는 칸), tier1, tier2   … 층별 계단 관중석 한 칸 (폭 8)
#   wall1, wall2, wall3                               … 층 수별 뒤 외벽 한 칸
#   roof1, roof2, roof3                               … 층 수별 지붕 한 칸 (철골 트러스·기둥 포함)
# 좌표는 게임(Stadium3D.jsx tierRows)과 같은 '구장 단위'. 스탠드 기준 Blender −Y = 바깥쪽(glTF +Z), +Y = 경기장 쪽.
# 재질 이름이 역할: concrete · accent(구단 색) · glass · void(어두운 출입구) · steel · roof
import math
import os
import bpy
import bmesh

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'frontend', 'public', 'models')
ROWS, ROW_D, ROW_H = 7, 1.6, 0.95
BAY = 8.0
HX = BAY / 2

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
MATS = {}


def mat(name):
    if name not in MATS:
        MATS[name] = bpy.data.materials.new(name)
    return MATS[name]


def tier_rows(t):
    v0 = t * ROWS * ROW_D * 0.72
    y0 = t * (ROWS * ROW_H + 3.2)
    return [dict(v=v0 + r * ROW_D, y=y0 + r * ROW_H + 0.6, base=(y0 + r * ROW_H - 1.2) if t else 0.0) for r in range(ROWS)]


def dims(n):
    last = tier_rows(n - 1)[-1]
    top = last['y'] + 1.4
    depth = last['v'] + ROW_D
    return top, depth


class Part:
    """한 모듈 = 여러 조각을 모아 하나의 객체로"""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.mats = []

    def mi(self, m):
        if m not in self.mats:
            self.mats.append(m)
        return self.mats.index(m)

    def prism(self, profile, x0, x1, m):
        """(y, z) 단면을 x0→x1로 밀어낸 기둥"""
        k = self.mi(m)
        a = [self.bm.verts.new((x0, y, z)) for (y, z) in profile]
        b = [self.bm.verts.new((x1, y, z)) for (y, z) in profile]
        n = len(profile)
        f = self.bm.faces.new(a[::-1]); f.material_index = k
        f = self.bm.faces.new(b); f.material_index = k
        for i in range(n):
            j = (i + 1) % n
            f = self.bm.faces.new((a[i], a[j], b[j], b[i])); f.material_index = k

    def box(self, m, c, s):
        cx, cy, cz = c
        sx, sy, sz = (s[0] / 2, s[1] / 2, s[2] / 2)
        self.prism([(cy - sy, cz - sz), (cy + sy, cz - sz), (cy + sy, cz + sz), (cy - sy, cz + sz)], cx - sx, cx + sx, m)

    def strut(self, m, a, b, r=0.12, verts=6):
        from mathutils import Vector, Matrix
        A, B = Vector(a), Vector(b)
        d = B - A
        L = d.length
        q = Vector((0, 0, 1)).rotation_difference(d.normalized())
        k = self.mi(m)
        ring = [Vector((r * math.cos(2 * math.pi * i / verts), r * math.sin(2 * math.pi * i / verts), 0)) for i in range(verts)]
        lo = [self.bm.verts.new(A + q @ p) for p in ring]
        hi = [self.bm.verts.new(A + q @ (p + Vector((0, 0, L)))) for p in ring]
        for i in range(verts):
            j = (i + 1) % verts
            f = self.bm.faces.new((lo[i], lo[j], hi[j], hi[i])); f.material_index = k

    def done(self):
        me = bpy.data.meshes.new(self.name)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.to_mesh(me)
        self.bm.free()
        for m in self.mats:
            me.materials.append(mat(m))
        o = bpy.data.objects.new(self.name, me)
        bpy.context.collection.objects.link(o)
        return o


def tier(t, vom=False):
    p = Part(f'tier{t}' + ('_vom' if vom else ''))
    rows = tier_rows(t)
    # 계단 단면 (경기장 쪽이 +Y)
    prof = []
    front = -(rows[0]['v'] - ROW_D / 2)
    back = -(rows[-1]['v'] + ROW_D / 2)
    prof.append((front, rows[0]['base'] if t else 0.0))
    for r in rows:
        prof.append((-(r['v'] - ROW_D / 2), r['y']))
        prof.append((-(r['v'] + ROW_D / 2), r['y']))
    prof.append((back, rows[-1]['base'] if t else 0.0))
    # 단면은 반시계 방향이어야 한다 (뒤집어 넣는다)
    p.prism(prof[::-1], -HX, HX, 'concrete')
    # 앞 난간: 아래층은 낮은 콘크리트 벽, 위층은 구단 색 띠
    if t:
        p.box('accent', (0, front + 0.18, rows[0]['base'] + 0.1), (BAY, 0.36, 1.5))
    else:
        p.box('concrete', (0, front + 0.18, 0.55), (BAY, 0.36, 1.1))
        p.box('steel', (0, front + 0.18, 1.18), (BAY, 0.12, 0.12))  # 난간 손잡이
    # 계단 단 끝선 (줄마다 얇은 노란 안전선 대신 밝은 모서리)
    for r in rows:
        p.box('trim', (0, -(r['v'] - ROW_D / 2) - 0.05, r['y'] + 0.01), (BAY, 0.1, 0.04))
    if vom:
        # 관중 출입구(보미토리): 가운데 줄에 어두운 입구 + 양옆 난간
        r = rows[3]
        y = -(r['v'] - ROW_D / 2)
        p.box('void', (0, y + 0.02, rows[2]['y'] - 0.9), (2.4, 0.06, 1.9))
        for sx in (-1, 1):
            p.box('concrete', (sx * 1.35, y + 0.6, rows[2]['y'] + 0.2), (0.25, 1.4, 0.9))
            p.box('steel', (sx * 1.35, y + 0.6, rows[2]['y'] + 0.72), (0.1, 1.4, 0.08))
    return p.done()


def wall(n):
    p = Part(f'wall{n}')
    top, depth = dims(n)
    yi, yo = -depth, -(depth + 1.2)
    H = top + 0.6
    p.box('concrete', (0, (yi + yo) / 2, H / 2 - 0.6), (BAY, 1.2, H))
    # 바깥 면: 세로 핀, 유리띠, 구단 색 띠, 출입문과 차양
    gz0, gz1 = top - 4.2, top - 1.0
    p.box('glass', (0, yo - 0.02, (gz0 + gz1) / 2), (BAY, 0.04, gz1 - gz0))
    p.box('accent', (0, yo - 0.05, gz0 - 0.35), (BAY, 0.1, 0.5))
    for fx in (-HX + 0.2, -HX + 2.2, 0.2, 2.2):
        p.box('concrete', (fx, yo - 0.25, H / 2 - 0.6), (0.4, 0.5, H))
    p.box('void', (1.2, yo - 0.02, 1.4), (2.6, 0.04, 3.0))
    p.box('steel', (1.2, yo - 0.8, 3.1), (3.4, 1.6, 0.15))  # 차양
    p.box('concrete', (0, yo - 0.3, top + 0.35), (BAY, 0.8, 0.5))  # 갓돌
    return p.done()


def roof(n):
    p = Part(f'roof{n}')
    top, depth = dims(n)
    ry = top + 5
    yf, yb = 4.0, -(depth + 2.0)
    zf, zb = ry + 0.4, ry - 0.3  # 뒤로 살짝 기울어 빗물이 빠진다
    # 지붕판 (두께 0.3) + 골 무늬
    p.prism([(yf, zf - 0.3), (yf, zf), (yb, zb), (yb, zb - 0.3)][::-1], -HX, HX, 'roof')
    for i in range(8):
        x = -HX + 0.5 + i
        p.prism([(yf, zf + 0.12), (yf, zf), (yb, zb), (yb, zb + 0.12)][::-1], x - 0.1, x + 0.1, 'roof')
    # 앞 테두리 (구단 색) + 아래 도리
    p.box('accent', (0, yf - 0.2, zf - 0.4), (BAY, 0.5, 1.1))
    for k in range(1, 5):
        y = yf + (yb - yf) * k / 5
        z = zf + (zb - zf) * k / 5 - 0.45
        p.box('steel', (0, y, z), (BAY, 0.25, 0.35))
    # 캔틸레버 트러스 (칸 가운데): 기둥 꼭대기에서 앞 끝까지 위 현재·아래 현재·사재
    yc = -(depth + 1.6)
    zt = ry + 4.6
    p.strut('steel', (0, yc, 0), (0, yc, zt), r=0.45, verts=10)  # 기둥
    p.strut('steel', (0, yc, zt), (0, yf - 0.2, zf + 0.3), r=0.2)  # 위 현재
    p.strut('steel', (0, yc, zb + 0.2), (0, yf - 0.2, zf + 0.1), r=0.16)  # 아래 현재(지붕 위)
    segs = 6
    for i in range(segs):
        t0, t1 = i / segs, (i + 1) / segs
        ya, yb2 = yc + (yf - 0.2 - yc) * t0, yc + (yf - 0.2 - yc) * t1
        top0 = zt + (zf + 0.3 - zt) * t0
        bot1 = zb + 0.2 + (zf + 0.1 - zb - 0.2) * t1
        top1 = zt + (zf + 0.3 - zt) * t1
        p.strut('steel', (0, ya, top0), (0, yb2, bot1), r=0.1)
        p.strut('steel', (0, yb2, bot1), (0, yb2, top1), r=0.08)
    p.strut('steel', (0, yc, zt), (0, yc - 6, 0.0), r=0.14)  # 뒤 버팀줄
    return p.done()


for t in range(3):
    tier(t)
tier(0, vom=True)
for n in (1, 2, 3):
    wall(n)
    roof(n)

bpy.ops.object.select_all(action='SELECT')
path = os.path.join(OUT, 'stand.glb')
bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_texcoords=False, export_normals=True, export_materials='EXPORT', export_yup=True)
print('wrote', path, os.path.getsize(path), 'bytes')
