# 화면(메뉴)마다 머리 배경으로 까는 실제 축구 장소를 Blender(Cycles)로 렌더한다.
#   blender.exe -b --factory-startup -P tools/blender/build_sections.py -- [home|squad|all] [samples]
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


if WHICH in ('all', 'home'):
    home()
if WHICH in ('all', 'squad'):
    squad()
print('done')
