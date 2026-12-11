# 화면(메뉴)마다 머리 배경으로 까는 실제 축구 장소를 Blender(Cycles)로 렌더한다.
#   blender.exe -b --factory-startup -P tools/blender/build_sections.py -- [all|이름,이름…] [samples]  (이름: home squad tactics league transfer club inbox)
# 결과: frontend/public/scenes/sec-<이름>.webp (1600×640)
# 색은 중립(흰 조명·흰 유니폼) — 화면에서 구단 색을 CSS로 덧입힌다. 글자·로고는 넣지 않는다.
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(__file__))
_argv = sys.argv
sys.argv = ['none' if a == 'all' else a for a in sys.argv]  # build_rooms가 'all'을 보고 자기 그림을 다시 렌더하지 않게
import build_rooms as R  # 도우미(재질·상자·조명·카메라)만 쓴다
sys.argv = _argv
import bpy

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
WHICH = argv[0] if argv else 'all'
pm, box, cyl, ball, area, camera = R.pm, R.box, R.cyl, R.ball, R.area, R.camera


def reset():
    sc = R.reset()
    sc.render.resolution_x = 1600
    sc.render.resolution_y = 640
    return sc


def emit(name, color, strength):
    return pm(name, (0, 0, 0), 1.0, emit=color, strength=strength)


# ───────────────────────── 홈: 선수 입장 터널 ─────────────────────────
def crowd_mat():
    """관중석: 작은 점무늬로 옷 색이 섞인 어두운 관중 + 드문드문 휴대폰 빛"""
    m = bpy.data.materials.new('crowd')
    m.use_nodes = True
    nt = m.node_tree
    pb = nt.nodes['Principled BSDF']
    pb.inputs['Roughness'].default_value = 0.9
    tc = nt.nodes.new('ShaderNodeTexCoord')
    vo = nt.nodes.new('ShaderNodeTexVoronoi')
    vo.inputs['Scale'].default_value = 3.2
    nt.links.new(tc.outputs['Object'], vo.inputs['Vector'])
    cr = nt.nodes.new('ShaderNodeValToRGB')
    e = cr.color_ramp.elements
    e[0].position, e[0].color = 0.0, (0.02, 0.02, 0.03, 1)
    e[1].position, e[1].color = 1.0, (0.16, 0.15, 0.17, 1)
    for p, c in ((0.3, (0.11, 0.03, 0.03, 1)), (0.55, (0.03, 0.05, 0.13, 1)), (0.8, (0.2, 0.17, 0.14, 1))):
        n = e.new(p)
        n.color = c
    nt.links.new(vo.outputs['Color'], cr.inputs['Fac'])
    nt.links.new(cr.outputs['Color'], pb.inputs['Base Color'])
    return m


def home():
    sc = reset()
    random.seed(4)
    conc = pm('conc', (0.012, 0.013, 0.016), 0.45)
    slat = pm('slat', (0.006, 0.007, 0.009), 0.22, 0.6)
    floor = pm('floor', (0.01, 0.011, 0.013), 0.18)
    strip = emit('strip', (0.8, 0.9, 1.0), 2.2)
    ceil_l = emit('ceil_l', (1.0, 0.96, 0.9), 3.5)
    L = 16.0
    W = 3.4
    H = 3.1
    box(floor, (W, L, 0.1), (0, L / 2, -0.05))
    box(conc, (W, L, 0.2), (0, L / 2, H + 0.1))
    box(conc, (W + 1, 0.2, H + 1), (0, -0.6, H / 2))  # 카메라 뒤 막힘
    for sx in (-1, 1):
        box(conc, (0.2, L, H), (sx * (W / 2 + 0.1), L / 2, H / 2))
        for i in range(int(L / 0.5)):
            box(slat, (0.05, 0.34, H - 0.7), (sx * (W / 2 - 0.02), 0.3 + i * 0.5, H / 2 + 0.05), bevel=0.012)
        box(strip, (0.025, L, 0.025), (sx * (W / 2 - 0.06), L / 2, 0.36))
    for i in range(8):
        box(ceil_l, (W * 0.55, 0.1, 0.03), (0, 1.0 + i * 2.0, H - 0.01))
    # 입장 경로 매트(살짝 밝은 줄)
    box(pm('mat', (0.025, 0.026, 0.03), 0.55), (1.3, L, 0.012), (0, L / 2, 0.006))
    # 출구 문틀
    box(conc, (W + 1.4, 0.5, 0.6), (0, L + 0.2, H + 0.1))
    for sx in (-1, 1):
        box(conc, (0.7, 0.5, H + 0.4), (sx * (W / 2 + 0.35), L + 0.2, H / 2))
    # 바깥: 조명 받은 피치(줄무늬) · 광고판 · 맞은편 2층 스탠드 · 지붕 · 조명
    g1 = pm('grass', (0.07, 0.3, 0.08), 0.85)
    g2 = pm('grass2', (0.09, 0.36, 0.1), 0.85)
    for i in range(16):
        box(g1 if i % 2 else g2, (120, 4, 0.05), (0, L + 1 + i * 4 + 2, -0.03))
    white = pm('line', (0.85, 0.85, 0.85), 0.6)
    box(white, (120, 0.12, 0.06), (0, L + 5, 0))
    box(white, (0.12, 60, 0.06), (0, L + 35, 0))
    adv = emit('adv', (0.75, 0.85, 1.0), 6)
    box(adv, (120, 0.1, 0.9), (0, L + 62, 0.45))
    crowd = crowd_mat()
    for k, (y0, z0, d) in enumerate(((L + 64, 0.9, 16), (L + 82, 11.5, 14))):
        s = box(crowd, (130, d, 0.2), (0, y0 + d / 2, z0 + d * 0.32))
        s.rotation_euler = (math.radians(33), 0, 0)
        box(pm('fascia', (0.02, 0.022, 0.03), 0.4), (130, 0.3, 1.2), (0, y0 + d + 0.5, z0 + d * 0.64 + 0.3))
    flash = emit('flash', (1, 1, 1), 40)
    for _ in range(320):
        t = random.uniform(0, 1)
        y0, z0, d = ((L + 64, 0.9, 16), (L + 82, 11.5, 14))[random.random() < 0.45]
        ball(flash, 0.05, (random.uniform(-55, 55), y0 + t * d * math.cos(math.radians(33)), z0 + 0.3 + t * d * math.sin(math.radians(33))))
    box(pm('roof', (0.015, 0.015, 0.02), 0.5), (140, 18, 0.6), (0, L + 92, 26))
    lamp = emit('lamp', (1, 0.98, 0.94), 80)
    for x in range(-50, 51, 10):
        box(lamp, (3, 0.3, 0.5), (x, L + 84, 25.4))
    # 피치 위 강한 조명(지붕에 가려 터널 안은 어둡게 남는다)
    for x in (-30, 0, 30):
        bpy.ops.object.light_add(type='AREA', location=(x, L + 30, 30))
        l = bpy.context.active_object
        l.data.energy = 90000
        l.data.size = 20
        l.data.color = (1, 0.98, 0.94)
    # 출구에서 안쪽으로 번지는 빛 — 바닥에 긴 반사
    area((0, L + 0.8, 1.6), (math.radians(90), 0, 0), 3, 700, (0.95, 0.97, 1.0))
    w = sc.world.node_tree.nodes['Background']
    w.inputs[0].default_value = (0.015, 0.022, 0.045, 1)
    # 출구 쪽 공기(옅은 안개) — 빛이 번져 보이게
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, L + 30, 12))
    fog = bpy.context.active_object
    fog.scale = (130, 60, 26)
    fm = bpy.data.materials.new('fog')
    fm.use_nodes = True
    fm.node_tree.nodes.remove(fm.node_tree.nodes['Principled BSDF'])
    vol = fm.node_tree.nodes.new('ShaderNodeVolumePrincipled')
    vol.inputs['Density'].default_value = 0.0035
    fm.node_tree.links.new(vol.outputs[0], fm.node_tree.nodes['Material Output'].inputs['Volume'])
    fog.data.materials.append(fm)
    camera(sc, (0.5, 0.4, 1.3), (0, 24, 2.0), lens=22, fstop=2.0, focus=16)
    R.render(sc, 'sec-home.webp')


# ───────────────────────── 스쿼드: 드레싱룸 락커 ─────────────────────────
def shirt_mesh(cloth):
    """Kit 아이콘과 같은 윤곽을 부풀린 셔츠(약 0.66m 폭) — 세워서 카메라(−y)를 보게"""
    import bmesh
    svg = [(11, 3), (6, 5), (1, 11), (5, 15), (8, 12.5), (8, 29), (24, 29), (24, 12.5), (27, 15), (31, 11), (26, 5), (21, 3)]
    neck = [(21 - 10 * t, 3 + 8 * t * (1 - t)) for t in [i / 8 for i in range(1, 8)]]
    pts = [(x - 16, 16 - y) for (x, y) in svg + neck]
    bm = bmesh.new()
    vs = [bm.verts.new((x, y, 0)) for (x, y) in pts]
    f = bm.faces.new(vs)
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in [e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)]:
        v.co.z = 1.6
    me = bpy.data.meshes.new('shirt')
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new('shirt', me)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    o.location.z = -0.8
    bpy.ops.object.transform_apply(location=True)
    b = o.modifiers.new('bevel', 'BEVEL')
    b.width = 0.75
    b.segments = 5
    rm = o.modifiers.new('remesh', 'REMESH')
    rm.mode = 'SMOOTH'
    rm.octree_depth = 7
    sm = o.modifiers.new('smooth', 'SMOOTH')
    sm.iterations = 4
    tex = bpy.data.textures.new('folds', 'CLOUDS')
    tex.noise_scale = 10.0
    d = o.modifiers.new('disp', 'DISPLACE')
    d.texture = tex
    d.strength = 0.5
    d.direction = 'Z'
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.shade_smooth()
    me = o.data
    me.materials.append(cloth)
    bpy.data.objects.remove(o)
    return me


def squad():
    sc = reset()
    random.seed(7)
    wood = pm('wood', (0.11, 0.065, 0.035), 0.38)
    wood_d = pm('wood_d', (0.05, 0.03, 0.018), 0.45)
    back = pm('back', (0.012, 0.014, 0.018), 0.5)
    tile = pm('tile', (0.03, 0.032, 0.038), 0.12)
    cloth = pm('kit', (0.78, 0.79, 0.81), 0.8)
    cloth.node_tree.nodes['Principled BSDF'].inputs['Sheen Weight'].default_value = 0.5
    plate = pm('plate', (0.5, 0.48, 0.42), 0.3, 1.0)
    led = emit('led', (1.0, 0.95, 0.86), 5)
    sm = shirt_mesh(cloth)
    box(tile, (30, 10, 0.1), (0, 0, -0.05))
    box(back, (30, 0.2, 4), (0, 2.3, 2))
    N = 11
    CW = 0.95
    x0 = -(N - 1) * CW / 2
    for i in range(N):
        x = x0 + i * CW
        box(back, (CW, 0.05, 2.3), (x, 2.12, 1.45))
        box(wood, (0.06, 0.6, 2.5), (x - CW / 2, 1.85, 1.45), bevel=0.012)
        box(wood, (CW, 0.6, 0.05), (x, 1.85, 2.15), bevel=0.012)
        box(wood, (CW, 0.6, 0.06), (x, 1.85, 0.32), bevel=0.012)
        box(plate, (0.3, 0.015, 0.06), (x, 1.545, 2.42), bevel=0.004)
        box(led, (CW - 0.12, 0.03, 0.015), (x, 1.6, 2.115))
        # 선반 아래 조명: 유니폼을 위에서 비춰 칸마다 빛 웅덩이
        bpy.ops.object.light_add(type='AREA', location=(x, 1.75, 2.08))
        la = bpy.context.active_object
        la.data.energy = 22
        la.data.size = 0.6
        la.data.color = (1, 0.93, 0.82)
        o = bpy.data.objects.new('shirt', sm)
        sc.collection.objects.link(o)
        o.scale = (0.021, 0.021, 0.021)
        o.rotation_euler = (math.radians(90), 0, math.radians(random.uniform(-4, 4)))
        o.location = (x, 2.0, 1.4)
        box(pm('hanger', (0.55, 0.55, 0.57), 0.25, 1.0), (0.36, 0.015, 0.015), (x, 2.04, 1.74))
        boot = pm('boot', (0.015, 0.015, 0.018), 0.25)
        for bx in (-0.1, 0.1):
            box(boot, (0.1, 0.28, 0.09), (x + bx, 1.8, 0.4), bevel=0.035)
        r = random.random()
        if r < 0.3:
            ball(pm('ball', (0.8, 0.8, 0.8), 0.35), 0.11, (x + 0.2, 1.85, 2.29))
        elif r < 0.65:
            box(pm('towel', (0.6, 0.6, 0.62), 0.95), (0.4, 0.3, 0.09), (x, 1.85, 2.22), bevel=0.04)
    box(wood, (0.06, 0.6, 2.5), (x0 + N * CW - CW / 2, 1.85, 1.45), bevel=0.012)
    box(wood_d, (N * CW + 0.2, 0.7, 0.12), (0, 1.85, 2.65))
    box(wood, (N * CW, 0.42, 0.06), (0, 1.05, 0.46), bevel=0.015)
    for bx in (-4.2, -2, 0, 2, 4.2):
        box(wood_d, (0.06, 0.36, 0.44), (bx, 1.05, 0.22))
    ball(pm('ball', (0.8, 0.8, 0.8), 0.35), 0.11, (0.9, 0.95, 0.6))
    for i in range(0, N, 2):
        bpy.ops.object.light_add(type='SPOT', location=(x0 + i * CW, -0.6, 3.4))
        l = bpy.context.active_object
        l.data.energy = 300
        l.data.spot_size = math.radians(60)
        l.data.spot_blend = 0.7
        l.data.color = (1, 0.93, 0.84)
        l.rotation_euler = (math.radians(38), 0, 0)
    area((-2, -3, 2.4), (math.radians(80), 0, math.radians(-20)), 6, 60, (0.8, 0.88, 1.0))
    # 락커 줄을 비스듬히 따라 보는 구도 — 가까운 칸은 흐리게
    camera(sc, (-1.5, -1.7, 1.25), (0.5, 2.0, 1.42), lens=26, fstop=2.4, focus=4.1)
    R.render(sc, 'sec-squad.webp')


# ───────────────────────── 공통: 돌림판(선반 깎기) 모양 ─────────────────────────
def lathe(name, prof, m, loc=(0, 0, 0), steps=48):
    """prof: [(반지름, 높이)…] 아래→위 윤곽을 z축으로 돌려 컵·병·전등을 만든다"""
    import bmesh
    bm = bmesh.new()
    rings = []
    for k in range(steps):
        a = 2 * math.pi * k / steps
        rings.append([bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for (r, z) in prof])
    for k in range(steps):
        r0, r1 = rings[k], rings[(k + 1) % steps]
        for j in range(len(prof) - 1):
            bm.faces.new((r0[j], r1[j], r1[j + 1], r0[j + 1]))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(m)
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.location = loc
    return o


def bokeh_window(y, z0, w, h, n=60, seed=1, warm=True):
    """창밖 도시 불빛: 멀리 흩뿌린 작은 빛 — 얕은 심도로 동그랗게 번진다"""
    random.seed(seed)
    for i in range(n):
        c = random.choice([(1, 0.75, 0.45), (1, 0.9, 0.7), (0.6, 0.75, 1.0)] if warm else [(0.6, 0.75, 1.0), (1, 1, 1)])
        ball(emit(f'city{i % 3}{seed}', c, random.uniform(6, 20)), random.uniform(0.04, 0.1),
             (random.uniform(-w / 2, w / 2), y + random.uniform(0, 6), z0 + random.uniform(0, h)))


# ───────────────────────── 전술: 감독실 전술판 ─────────────────────────
def tactics():
    sc = reset()
    random.seed(11)
    wall = pm('wall', (0.03, 0.033, 0.04), 0.7)
    box(wall, (20, 0.2, 6), (0, 2.2, 3))
    box(pm('floor', (0.02, 0.02, 0.022), 0.3), (20, 10, 0.1), (0, 0, -0.05))
    # 전술판: 알루미늄 틀 + 짙은 초록 펠트 + 흰 경기장 선
    BW, BH, BZ = 3.6, 2.2, 1.75
    box(pm('frame', (0.6, 0.62, 0.65), 0.25, 1.0), (BW + 0.1, 0.06, BH + 0.1), (0, 2.08, BZ), bevel=0.02)
    box(pm('felt', (0.03, 0.16, 0.06), 0.9), (BW, 0.05, BH), (0, 2.05, BZ))
    line = pm('chalk', (0.85, 0.88, 0.86), 0.6)
    y = 2.02
    T = 0.018
    # 가로로 누운 경기장(왼쪽 골 → 오른쪽 골)
    PW, PH = BW - 0.3, BH - 0.3
    for z in (BZ - PH / 2, BZ + PH / 2):
        box(line, (PW, 0.01, T), (0, y, z))
    for x in (-PW / 2, PW / 2, 0):
        box(line, (T, 0.01, PH), (x, y, BZ))
    bpy.ops.mesh.primitive_torus_add(major_radius=0.3, minor_radius=0.009, location=(0, y, BZ), rotation=(math.radians(90), 0, 0))
    bpy.context.active_object.data.materials.append(line)
    for sx in (-1, 1):
        x = sx * PW / 2
        box(line, (0.5, 0.01, T), (x - sx * 0.25, y, BZ + 0.62))
        box(line, (0.5, 0.01, T), (x - sx * 0.25, y, BZ - 0.62))
        box(line, (T, 0.01, 1.24), (x - sx * 0.5, y, BZ))
        box(line, (0.2, 0.01, T), (x - sx * 0.1, y, BZ + 0.3))
        box(line, (0.2, 0.01, T), (x - sx * 0.1, y, BZ - 0.3))
        box(line, (T, 0.01, 0.6), (x - sx * 0.2, y, BZ))
    # 자석 말: 내 팀(흰) 4-4-2, 상대(빨강) 4-3-3
    mine = pm('mag_me', (0.85, 0.86, 0.88), 0.3)
    opp = pm('mag_op', (0.55, 0.05, 0.05), 0.3)
    form_me = [(-1.6, 0)] + [(-1.0, z) for z in (-0.75, -0.25, 0.25, 0.75)] + [(-0.35, z) for z in (-0.75, -0.25, 0.25, 0.75)] + [(0.3, z) for z in (-0.25, 0.25)]
    form_op = [(1.6, 0)] + [(1.0, z) for z in (-0.75, -0.25, 0.25, 0.75)] + [(0.55, z) for z in (-0.45, 0, 0.45)] + [(0.0, z) for z in (-0.7, 0.05, 0.7)]
    for m, f in ((mine, form_me), (opp, form_op)):
        for (x, z) in f:
            cyl(m, 0.065, 0.04, (x + random.uniform(-0.03, 0.03), y - 0.02, BZ + z * 0.95), rot=(math.radians(90), 0, 0), verts=32)
    # 화살표(마커 선) 몇 개
    mark = pm('marker', (0.9, 0.75, 0.1), 0.5)
    for (x0, z0, ang, ln) in ((-0.35, 0.75, -20, 0.6), (-0.35, -0.75, 20, 0.6), (0.3, 0.25, 10, 0.5)):
        box(mark, (ln, 0.008, 0.016), (x0 + ln / 2 * math.cos(math.radians(ang)), y - 0.005, BZ + z0 * 0.95 + ln / 2 * math.sin(math.radians(ang))), rot=(0, math.radians(-ang), 0))
    # 판 아래 받침(마커 펜)
    box(pm('frame', (0.6, 0.62, 0.65), 0.25, 1.0), (BW, 0.12, 0.03), (0, 2.0, BZ - BH / 2 - 0.08))
    for i, c in enumerate(((0.05, 0.05, 0.6), (0.6, 0.05, 0.05), (0.05, 0.05, 0.05))):
        cyl(pm(f'pen{i}', c, 0.3), 0.012, 0.14, (-1.2 + i * 0.2, 1.97, BZ - BH / 2 - 0.05), rot=(0, math.radians(90), 0), verts=12)
    # 앞 책상 가장자리 · 클립보드
    box(pm('desk', (0.06, 0.04, 0.025), 0.35), (6, 1.4, 0.06), (0, -0.4, 0.78))
    box(pm('clip', (0.08, 0.08, 0.09), 0.4), (0.32, 0.45, 0.012), (0.9, -0.3, 0.82), rot=(0, 0, math.radians(15)))
    box(pm('paper', (0.8, 0.8, 0.78), 0.8), (0.28, 0.4, 0.004), (0.9, -0.3, 0.83), rot=(0, 0, math.radians(15)))
    # 조명: 위에서 판을 비추는 벽 조명 + 옅은 채움
    for x in (-1.2, 1.2):
        bpy.ops.object.light_add(type='SPOT', location=(x, 0.6, 3.6))
        l = bpy.context.active_object
        l.data.energy = 520
        l.data.spot_size = math.radians(70)
        l.data.spot_blend = 0.8
        l.data.color = (1, 0.95, 0.88)
        l.rotation_euler = (math.radians(35), 0, 0)
    area((0, -3, 2), (math.radians(80), 0, 0), 5, 50, (0.8, 0.88, 1.0))
    camera(sc, (-0.9, -2.2, 1.55), (0.15, 2.0, 1.7), lens=28, fstop=2.8, focus=4.2)
    R.render(sc, 'sec-tactics.webp')


# ───────────────────────── 리그: 우승 트로피와 전광판 ─────────────────────────
def league():
    sc = reset()
    gold = pm('gold', (0.95, 0.72, 0.3), 0.18, 1.0)
    silver = pm('silver', (0.85, 0.86, 0.88), 0.12, 1.0)
    base = pm('base', (0.02, 0.02, 0.025), 0.25)
    box(pm('floor', (0.01, 0.01, 0.012), 0.12), (40, 30, 0.1), (0, 5, -0.05))
    # 받침대(검은 원기둥) + 트로피(돌림판)
    cyl(base, 0.55, 1.0, (0, 0, 0.5), verts=64)
    cyl(pm('rim', (0.8, 0.6, 0.25), 0.25, 1.0), 0.56, 0.03, (0, 0, 1.0), verts=64)
    prof = [(0.0, 0), (0.2, 0), (0.2, 0.06), (0.16, 0.1), (0.12, 0.12), (0.06, 0.2), (0.05, 0.35), (0.07, 0.42), (0.1, 0.46),
            (0.18, 0.52), (0.24, 0.62), (0.26, 0.74), (0.25, 0.82), (0.27, 0.86), (0.25, 0.88), (0.0, 0.88)]
    lathe('cup', prof, gold, (0, 0, 1.015))
    lathe('lid', [(0.0, 0), (0.24, 0), (0.2, 0.05), (0.1, 0.09), (0.04, 0.12), (0.05, 0.16), (0.0, 0.2)], gold, (0, 0, 1.9))
    for sx in (-1, 1):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.12, minor_radius=0.018, location=(sx * 0.3, 0, 1.75), rotation=(math.radians(90), 0, 0))
        o = bpy.context.active_object
        o.data.materials.append(gold)
        bpy.ops.object.shade_smooth()
    # 뒤 전광판: 순위표처럼 줄줄이 빛나는 막대(글자 없음)
    board = pm('board', (0.01, 0.01, 0.015), 0.4)
    box(board, (9, 0.2, 4.2), (0, 7, 3.2))
    rowc = emit('row', (0.35, 0.5, 0.9), 0.45)
    rowg = emit('rowg', (0.95, 0.7, 0.3), 1.2)
    random.seed(3)
    for i in range(10):
        z = 4.9 - i * 0.36
        box(rowg if i == 0 else rowc, (0.3, 0.05, 0.2), (-4.0, 6.88, z))
        box(rowg if i == 0 else rowc, (random.uniform(2.2, 3.4), 0.05, 0.12), (-2.2, 6.88, z))
        for k in range(5):
            box(rowc, (0.22, 0.05, 0.12), (0.8 + k * 0.62, 6.88, z))
    # 바닥 반사 위 금빛 꽃가루(색종이)
    random.seed(9)
    conf = [pm('cg', (0.95, 0.72, 0.3), 0.3, 1.0), pm('cs', (0.85, 0.86, 0.88), 0.3, 1.0)]
    for i in range(160):
        box(conf[i % 2], (0.05, 0.02, 0.003), (random.uniform(-4, 4), random.uniform(-1.5, 5), random.uniform(0.002, 4)),
            rot=(random.uniform(0, 3), random.uniform(0, 3), random.uniform(0, 3)))
    # 조명: 위에서 트로피를 때리는 핀 조명 + 뒤 테두리 빛
    bpy.ops.object.light_add(type='SPOT', location=(0, -1.0, 5.0))
    l = bpy.context.active_object
    l.data.energy = 2600
    l.data.spot_size = math.radians(24)
    l.data.spot_blend = 0.5
    l.data.color = (1, 0.93, 0.8)
    l.rotation_euler = (math.radians(12), 0, 0)
    for sx in (-1, 1):
        area((sx * 2.5, 2.5, 2.2), (math.radians(90), 0, math.radians(sx * 140)), 1.2, 400, (0.75, 0.85, 1.0))
        # 금 컵에 비칠 커다란 흰 판(반사용 조명)
        area((sx * 2.2, -1.5, 2.0), (math.radians(90), 0, math.radians(sx * 50)), 2.5, 260, (1, 0.95, 0.88), size_y=3)
    area((0, -3.5, 3.5), (math.radians(60), 0, 0), 4, 120, (1, 0.95, 0.9))
    camera(sc, (0.0, -4.4, 1.45), (0, 2, 1.95), lens=34, fstop=2.2, focus=4.4)
    R.render(sc, 'sec-league.webp')


# ───────────────────────── 이적: 계약 테이블 ─────────────────────────
def transfer():
    sc = reset()
    random.seed(5)
    table = pm('table', (0.035, 0.022, 0.014), 0.22)
    box(table, (5, 2.6, 0.08), (0, 1.0, 0.76), bevel=0.02)
    box(pm('floor', (0.01, 0.01, 0.012), 0.4), (30, 20, 0.1), (0, 0, -0.05))
    paper = pm('paper', (0.85, 0.84, 0.8), 0.8)
    ink = pm('ink', (0.05, 0.05, 0.06), 0.6)
    # 계약서 두 장(글자 대신 회색 줄)
    for (x, ang) in ((-0.2, -8), (0.45, 12)):
        o = box(paper, (0.42, 0.58, 0.003), (x, 0.7, 0.802), rot=(0, 0, math.radians(ang)))
        for k in range(9):
            d = -0.2 + k * 0.045
            box(pm('txt', (0.35, 0.35, 0.36), 0.8), (0.3 if k % 4 else 0.18, 0.006, 0.0008),
                (x + d * math.sin(math.radians(-ang)), 0.7 + d * math.cos(math.radians(ang)), 0.804), rot=(0, 0, math.radians(ang)))
        box(ink, (0.14, 0.004, 0.0008), (x + 0.05, 0.7 - 0.24, 0.805), rot=(0, 0, math.radians(ang + 6)))  # 서명
    # 만년필
    pen = cyl(pm('pen', (0.02, 0.02, 0.025), 0.15, 0.3), 0.016, 0.2, (0.1, 0.35, 0.822), rot=(math.radians(90), 0, math.radians(-35)), verts=24)
    cyl(pm('nib', (0.95, 0.75, 0.35), 0.15, 1.0), 0.012, 0.03, (0.06, 0.29, 0.82), rot=(math.radians(90), 0, math.radians(-35)), verts=24, r2=0.002)
    # 유리잔 · 명패 대신 서류철 · 휴대폰
    lathe('glass', [(0, 0), (0.04, 0), (0.045, 0.12), (0.043, 0.12), (0.038, 0.005), (0, 0.005)], pm('glass', (0.9, 0.9, 0.95), 0.02, trans=1.0), (-0.85, 0.95, 0.8))
    box(pm('folder', (0.05, 0.08, 0.16), 0.5), (0.46, 0.62, 0.02), (-0.95, 0.4, 0.81), rot=(0, 0, math.radians(20)), bevel=0.005)
    box(pm('phone', (0.01, 0.01, 0.012), 0.2, 0.5), (0.08, 0.16, 0.008), (0.95, 0.45, 0.805), rot=(0, 0, math.radians(-25)), bevel=0.006)
    # 가죽 의자 등받이(흐리게) · 창밖 도시 불빛
    for x in (-1.6, 1.7):
        box(pm('leather', (0.03, 0.02, 0.015), 0.4), (0.7, 0.2, 1.0), (x, 2.6, 1.2), bevel=0.08)
    bokeh_window(6, 0.8, 16, 4, n=110, seed=5)
    bpy.ops.object.light_add(type='SPOT', location=(0.2, 0.2, 2.6))
    l = bpy.context.active_object
    l.data.energy = 320
    l.data.spot_size = math.radians(55)
    l.data.spot_blend = 0.8
    l.data.color = (1, 0.88, 0.7)
    area((-3, -1, 2), (math.radians(70), 0, math.radians(-60)), 3, 60, (0.7, 0.8, 1.0))
    camera(sc, (-0.9, -0.75, 1.12), (0.15, 0.7, 0.8), lens=32, fstop=1.8, focus=1.75)
    R.render(sc, 'sec-transfer.webp')


# ───────────────────────── 구단: 해 질 녘 구장 외관 ─────────────────────────
def club():
    sc = reset()
    random.seed(2)
    w = sc.world.node_tree.nodes['Background']
    w.inputs[0].default_value = (0.05, 0.07, 0.14, 1)
    # 하늘: 지평선 쪽 노을 띠(먼 발광판)
    box(emit('dusk', (1.0, 0.45, 0.2), 1.4), (1600, 1, 18), (0, 260, 6))
    box(emit('dusk2', (0.35, 0.3, 0.6), 0.6), (1600, 1, 40), (0, 262, 34))
    box(pm('plaza', (0.03, 0.03, 0.035), 0.25), (300, 300, 0.1), (0, 60, -0.05))
    # 둥근 외벽: 원호를 따라 기둥 · 유리띠 · 지붕 테
    Rr = 70
    cx, cy = 0, 95
    col = pm('col', (0.18, 0.19, 0.21), 0.4, 0.3)
    glass = emit('glass', (1.0, 0.82, 0.55), 3.0)
    dark = pm('facade', (0.025, 0.028, 0.035), 0.4)
    roof = pm('roofe', (0.7, 0.72, 0.75), 0.3, 0.8)
    for k in range(-40, 41):
        a = math.radians(k * 1.6)
        x = cx + Rr * math.sin(a)
        y = cy - Rr * math.cos(a)
        rot = (0, 0, a)
        box(col, (0.7, 0.7, 22), (x, y, 11), rot=rot)
        seg = 2 * math.pi * Rr * 1.6 / 360
        box(dark, (seg, 0.4, 22), (x + 0.3 * math.sin(a), y + 0.3 * math.cos(a) + 0.6, 11), rot=rot)
        for z in (3.2, 9.5, 15.5):
            box(glass, (seg - 0.75, 0.2, 1.6 if z > 4 else 3.2), (x, y + 0.2, z), rot=rot)
        box(roof, (seg + 0.05, 6, 0.9), (x - 2 * math.sin(a), y - 2 * math.cos(a), 23.2), rot=rot)
    # 입구 차양 · 가로등 · 사람 실루엣(작은 기둥)
    box(pm('canopy', (0.8, 0.8, 0.82), 0.3, 0.6), (14, 4, 0.3), (0, cy - Rr - 2, 5.5))
    lamp = emit('lampp', (1, 0.85, 0.6), 30)
    for x in range(-60, 61, 12):
        y = cy - math.sqrt(max(Rr ** 2 - x ** 2, 0)) - 16
        cyl(pm('pole', (0.05, 0.05, 0.06), 0.4, 0.8), 0.12, 7, (x, y, 3.5), verts=10)
        ball(lamp, 0.35, (x, y, 7.1))
    person = pm('person', (0.015, 0.015, 0.02), 0.8)
    for _ in range(70):
        x = random.uniform(-40, 40)
        y = random.uniform(10, 22)
        cyl(person, 0.22, 1.7, (x, y, 0.85), verts=8)
        ball(person, 0.13, (x, y, 1.85))
    sun = bpy.data.lights.new('s', 'SUN')
    sun.energy = 1.2
    sun.color = (1, 0.6, 0.35)
    o = bpy.data.objects.new('s', sun)
    sc.collection.objects.link(o)
    o.rotation_euler = (math.radians(80), 0, math.radians(160))
    camera(sc, (-14, -45, 1.7), (4, 60, 13), lens=26, fstop=8, focus=70)
    R.render(sc, 'sec-club.webp')


# ───────────────────────── 메시지함: 감독 책상 ─────────────────────────
def inbox():
    sc = reset()
    desk = pm('desk', (0.05, 0.032, 0.02), 0.3)
    box(desk, (4, 2, 0.06), (0, 0.9, 0.76), bevel=0.01)
    box(pm('floor', (0.01, 0.01, 0.012), 0.4), (30, 20, 0.1), (0, 0, -0.05))
    # 노트북(화면 발광 — 받은 편지함처럼 줄)
    body = pm('alu', (0.35, 0.36, 0.38), 0.25, 1.0)
    box(body, (0.62, 0.42, 0.016), (0, 0.85, 0.797), bevel=0.004)
    scr = box(body, (0.62, 0.012, 0.4), (0, 1.07, 1.0), rot=(math.radians(-12), 0, 0), bevel=0.004)
    sp = emit('screen', (0.12, 0.16, 0.26), 1.0)
    box(sp, (0.57, 0.004, 0.35), (0, 1.06, 1.0), rot=(math.radians(-12), 0, 0))
    hi = emit('row_hi', (1, 1, 1), 5)
    # 받은 편지 줄: 화면 판에 붙여(부모) 기울기를 그대로 따른다 — 위 두 줄은 새 소식(밝게)
    for k in range(6):
        o = box(hi if k < 2 else emit('rowd', (0.4, 0.5, 0.75), 1.2), (0.48 if k % 2 else 0.4, 0.4, 0.035), (0, 0, 0))
        o.parent = scr
        o.location = (0.02 - (0.04 if k % 2 else 0), -0.9, 0.36 - k * 0.13)
    box(emit('accent', (0.5, 0.4, 1.0), 3), (0.04, 0.4, 0.75), (0, 0, 0)).parent = scr
    scr.children[-1].location = (-0.44, -0.9, 0.05)
    # 휴대폰(알림 빛) · 머그잔 · 서류 더미 · 스탠드 조명
    box(pm('phone', (0.01, 0.01, 0.012), 0.2, 0.5), (0.08, 0.16, 0.008), (0.55, 0.6, 0.795), rot=(0, 0, math.radians(18)), bevel=0.006)
    box(emit('notif', (0.4, 0.7, 1.0), 4), (0.065, 0.14, 0.001), (0.55, 0.6, 0.8), rot=(0, 0, math.radians(18)))
    lathe('mug', [(0, 0), (0.045, 0), (0.047, 0.1), (0.043, 0.1), (0.041, 0.006), (0, 0.006)], pm('mug', (0.75, 0.75, 0.74), 0.3), (-0.55, 0.75, 0.79))
    for i in range(5):
        box(pm('paper', (0.82, 0.81, 0.78), 0.8), (0.3, 0.42, 0.004), (-0.95, 0.85, 0.795 + i * 0.006), rot=(0, 0, math.radians(random.uniform(-10, 10))))
    lathe('lampshade', [(0.16, 0), (0.1, 0.12), (0.0, 0.13)], pm('shade', (0.02, 0.02, 0.025), 0.3, 0.6), (1.0, 1.2, 1.25))
    cyl(pm('pole', (0.05, 0.05, 0.06), 0.4, 0.8), 0.012, 0.5, (1.0, 1.2, 1.02), verts=10)
    bpy.ops.object.light_add(type='SPOT', location=(1.0, 1.2, 1.24))
    l = bpy.context.active_object
    l.data.energy = 90
    l.data.spot_size = math.radians(100)
    l.data.spot_blend = 1.0
    l.data.color = (1, 0.82, 0.6)
    bokeh_window(4.5, 0.5, 14, 4, n=100, seed=8)
    area((0, -2, 2), (math.radians(70), 0, 0), 4, 25, (0.7, 0.8, 1.0))
    camera(sc, (-0.75, -0.35, 1.18), (0.05, 1.0, 0.95), lens=30, fstop=1.8, focus=1.45)
    R.render(sc, 'sec-inbox.webp')


# tactics(전술판)는 당구대처럼 보여 화면에서 뺐다(#79) — 전술 화면은 감독실 그림(office.webp)을 쓴다. 필요하면 이름으로 직접 렌더.
SCENES = ('home', 'squad', 'league', 'transfer', 'club', 'inbox')
for n in SCENES + ('tactics',):
    if (WHICH == 'all' and n in SCENES) or n in WHICH.split(','):
        globals()[n]()
print('done')
