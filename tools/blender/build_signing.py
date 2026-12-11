# 이적 서명 연출용 그림을 Blender(Cycles)로 렌더한다 (화면 없이 실행).
#   blender.exe -b --factory-startup -P tools/blender/build_signing.py -- [all|desk|pen] [samples]
# 결과:
#   frontend/public/scenes/sign-desk.webp (1600×1000) — 밤 단장실 책상. 가운데는 비워 둔다(계약서 종이는 화면이 HTML로 얹는다: 글자가 또렷하게)
#   frontend/public/scenes/sign-pen.webp  (600×600, 투명) — 만년필. 펜촉 끝이 그림의 (10%, 90%) 자리에 오게 놓았다 — 화면이 서명 선을 따라 움직인다
# 색은 중립(검정·호두나무·황동) — 구단 색은 화면이 도장·띠로 덧입힌다. 글자·로고는 넣지 않는다.
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(__file__))
_argv = sys.argv
sys.argv = ['none' if a in ('all', 'desk', 'pen') else a for a in sys.argv]  # build_rooms가 자기 그림을 다시 렌더하지 않게
import build_rooms as R  # 도우미(재질·상자·조명·카메라)만 쓴다
sys.argv = _argv
import bpy

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
WHICH = argv[0] if argv else 'all'
pm, box, cyl, ball, area, camera = R.pm, R.box, R.cyl, R.ball, R.area, R.camera


def emit(name, color, strength):
    return pm(name, (0, 0, 0), 1.0, emit=color, strength=strength)


def pen_parts(L=1.0, r=0.05, gold=None, body=None):
    """만년필을 +X 방향(펜촉이 −X 끝)으로 원점에 눕혀 만든다. 부품 목록을 돌려준다."""
    gold = gold or pm('gold', (0.95, 0.72, 0.36), 0.18, 1.0)
    body = body or pm('lacquer', (0.012, 0.012, 0.016), 0.08, 0.0)
    rot = (0, math.radians(90), 0)
    parts = []
    # 몸통(뒤로 갈수록 살짝 굵어짐) · 꼬리 둥근 마개
    parts.append(cyl(body, r, L * 0.62, (L * 0.12, 0, 0), rot=rot, verts=40, r2=r * 0.92))
    parts.append(ball(body, r * 0.98, (L * 0.43, 0, 0), scale=(1.4, 1, 1)))
    # 금 띠 두 줄 · 클립
    for x in (L * 0.38, -L * 0.17):
        parts.append(cyl(gold, r * 1.04, 0.012, (x, 0, 0), rot=rot, verts=40))
    parts.append(box(gold, (L * 0.26, 0.012, 0.006), (L * 0.26, 0, r * 1.02), bevel=0.003))
    # 그립(앞쪽 가늘어짐) · 펜촉(금, 끝이 뾰족)
    parts.append(cyl(body, r * 0.82, L * 0.16, (-L * 0.26, 0, 0), rot=rot, verts=40, r2=r * 0.62))
    parts.append(cyl(gold, r * 0.6, L * 0.13, (-L * 0.4, 0, 0), rot=rot, verts=40, r2=0.002))
    for o in parts:
        o.select_set(True)
    return parts


# ───────────────────────── 책상 ─────────────────────────
def desk():
    sc = R.reset()
    sc.render.resolution_x = 1600
    sc.render.resolution_y = 1000
    random.seed(11)
    z = 0.76
    # 호두나무 책상 · 바닥 · 가죽 데스크 패드(검정에 가까운 녹색, 가장자리 박음질)
    box(pm('walnut', (0.05, 0.028, 0.016), 0.28), (4.2, 2.6, 0.06), (0, 0.4, z - 0.03), bevel=0.02)
    box(pm('floor', (0.01, 0.01, 0.012), 0.5), (30, 20, 0.1), (0, 0, -0.05))
    box(pm('pad', (0.02, 0.03, 0.026), 0.42), (1.7, 1.05, 0.008), (0, 0.18, z + 0.004), bevel=0.01)
    stitch = pm('stitch', (0.28, 0.26, 0.22), 0.6)
    for (sx, sy, w, h) in ((0, 0.18 + 0.5, 1.62, 0.004), (0, 0.18 - 0.5, 1.62, 0.004), (0.8, 0.18, 0.004, 0.97), (-0.8, 0.18, 0.004, 0.97)):
        box(stitch, (w, h, 0.002), (sx, sy, z + 0.009))
    # 왼쪽 위: 황동 스탠드 (갓 안쪽이 빛남) — 책상 위 따뜻한 빛 웅덩이
    brass = pm('brass', (0.8, 0.58, 0.3), 0.25, 1.0)
    cyl(brass, 0.12, 0.025, (-1.15, 0.95, z + 0.012), verts=40)
    cyl(brass, 0.012, 0.5, (-1.15, 0.95, z + 0.26), verts=16)
    cyl(pm('shade', (0.02, 0.06, 0.04), 0.35), 0.16, 0.18, (-1.05, 0.85, z + 0.52), rot=(math.radians(25), math.radians(-20), 0), verts=40, r2=0.07)
    bpy.ops.object.light_add(type='SPOT', location=(-0.95, 0.75, z + 0.48))
    l = bpy.context.active_object
    l.data.energy = 140
    l.data.spot_size = math.radians(95)
    l.data.spot_blend = 0.9
    l.data.color = (1, 0.82, 0.58)
    l.rotation_euler = (math.radians(28), math.radians(-24), 0)
    # 오른쪽 위: 물 잔
    cyl(pm('glass', (0.9, 0.92, 0.95), 0.02, trans=1.0), 0.05, 0.13, (1.0, 0.85, z + 0.065), verts=40)
    cyl(pm('water', (0.85, 0.9, 0.95), 0.02, trans=1.0), 0.046, 0.08, (1.0, 0.85, z + 0.045), verts=40)
    # 오른쪽 위: 가죽 수첩(덮개 닫힘) — 공은 점무늬가 장난감처럼 보여 뺐다
    box(pm('notebook', (0.035, 0.02, 0.012), 0.45), (0.34, 0.46, 0.03), (1.28, 0.95, z + 0.016), rot=(0, 0, math.radians(-12)), bevel=0.012)
    box(pm('band', (0.25, 0.04, 0.03), 0.5), (0.012, 0.47, 0.032), (1.36, 0.94, z + 0.017), rot=(0, 0, math.radians(-12)))
    # 왼쪽: 서류철 두 권 · 오른쪽 아래: 휴대폰 · 명함 몇 장
    box(pm('folder', (0.06, 0.09, 0.17), 0.5), (0.42, 0.58, 0.02), (-1.32, 0.15, z + 0.012), rot=(0, 0, math.radians(14)), bevel=0.005)
    box(pm('folder2', (0.12, 0.05, 0.04), 0.5), (0.42, 0.58, 0.02), (-1.36, 0.12, z + 0.034), rot=(0, 0, math.radians(6)), bevel=0.005)
    box(pm('phone', (0.01, 0.01, 0.012), 0.15, 0.5), (0.08, 0.16, 0.008), (1.22, -0.3, z + 0.006), rot=(0, 0, math.radians(-22)), bevel=0.006)
    for k in range(3):
        box(pm('card', (0.82, 0.8, 0.75), 0.7), (0.09, 0.05, 0.0012), (1.05 + k * 0.012, 0.05 + k * 0.01, z + 0.002 + k * 0.0013), rot=(0, 0, math.radians(8 + k * 9)))
    # 창밖 도시 불빛(흐리게) · 차가운 보조광
    for k in range(120):
        x, zz = random.uniform(-6, 6), random.uniform(0.2, 2.6)
        c = (1, 0.75, 0.45) if random.random() < 0.7 else (0.6, 0.75, 1)
        ball(emit(f'bk{k % 6}', c, random.uniform(2, 7)), random.uniform(0.02, 0.06), (x, 6, zz))
    area((0, -1.5, 3), (math.radians(30), 0, 0), 4, 22, (0.75, 0.82, 1.0))
    area((0, 0.2, 2.4), (0, 0, 0), 1.6, 10, (1, 0.92, 0.82))
    camera(sc, (0, -1.75, 2.5), (0, 0.32, z), lens=30, fstop=2.8, focus=2.55)
    R.render(sc, 'sign-desk.webp')


# ───────────────────────── 만년필(투명 배경) ─────────────────────────
def pen():
    sc = R.reset()
    sc.render.resolution_x = 600
    sc.render.resolution_y = 600
    sc.render.film_transparent = True
    sc.render.image_settings.color_mode = 'RGBA'
    L = 1.0
    pen_parts(L)
    # 펜촉(−X 끝, x = −0.62*0.465)이 그림의 (10%, 90%)에 오도록: 눕힌 펜을 45° 돌리고 옮긴다
    bpy.ops.object.empty_add(location=(0, 0, 0))
    root = bpy.context.active_object
    for o in [x for x in bpy.data.objects if x.type == 'MESH']:
        o.parent = root
    root.rotation_euler = (math.radians(-18), 0, math.radians(45))  # 꼬리를 살짝 들어 잡은 펜처럼
    tip = L * 0.465 * math.cos(math.radians(18))
    root.location = (-0.4 + tip * math.cos(math.radians(45)), -0.4 + tip * math.sin(math.radians(45)), 0)
    bpy.ops.object.camera_add(location=(0, 0, 3))
    cam = bpy.context.active_object
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 1.0
    sc.camera = cam
    area((-1.2, -1.0, 2.5), (math.radians(35), math.radians(-30), 0), 2, 260, (1, 0.93, 0.85))
    area((1.4, 1.2, 1.6), (math.radians(-50), math.radians(40), 0), 1.2, 140, (0.7, 0.8, 1.0))
    R.render(sc, 'sign-pen.webp')


if WHICH in ('all', 'desk'):
    desk()
if WHICH in ('all', 'pen'):
    pen()
print('done')
