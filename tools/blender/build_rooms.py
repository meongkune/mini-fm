# 기자회견장·감독실 배경 그림을 Blender(Cycles)로 렌더한다 (화면 없이 실행).
#   blender.exe -b --factory-startup -P tools/blender/build_rooms.py -- [press|office] [samples]
# 결과: frontend/public/scenes/press.webp, office.webp (1600×900)
# 색은 일부러 중립(짙은 남회색) — 화면에서 구단 색을 CSS로 덧입힌다. 글자·로고는 넣지 않는다.
import math
import os
import sys
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'frontend', 'public', 'scenes')
os.makedirs(OUT, exist_ok=True)
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
WHICH = argv[0] if argv else 'all'
SAMPLES = int(argv[1]) if len(argv) > 1 else 96


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = True
    sc.render.resolution_x = 1600
    sc.render.resolution_y = 900
    sc.render.image_settings.file_format = 'WEBP'
    sc.render.image_settings.quality = 84
    sc.view_settings.view_transform = 'Filmic' if 'Filmic' in [i.identifier for i in type(sc.view_settings).bl_rna.properties['view_transform'].enum_items] else 'AgX'
    w = bpy.data.worlds.new('w')
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.01, 0.012, 0.02, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = 1.0
    sc.world = w
    return sc


def pm(name, color, rough=0.6, metal=0.0, emit=None, strength=0.0, alpha=1.0, trans=0.0):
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
    if trans:
        b.inputs['Transmission Weight'].default_value = trans
    return m


def box(m, size, loc, rot=(0, 0, 0), bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.scale = size
    o.data.materials.append(m)
    if bevel:
        md = o.modifiers.new('b', 'BEVEL')
        md.width = bevel
        md.segments = 3
    return o


def cyl(m, r, h, loc, rot=(0, 0, 0), verts=24, r2=None):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=h, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.data.materials.append(m)
    bpy.ops.object.shade_smooth()
    return o


def ball(m, r, loc, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=24, ring_count=12)
    o = bpy.context.active_object
    o.scale = scale
    o.data.materials.append(m)
    bpy.ops.object.shade_smooth()
    return o


def area(loc, rot, size, power, color=(1, 1, 1), size_y=None):
    bpy.ops.object.light_add(type='AREA', location=loc, rotation=rot)
    l = bpy.context.active_object
    l.data.energy = power
    l.data.color = color
    l.data.size = size
    if size_y:
        l.data.shape = 'RECTANGLE'
        l.data.size_y = size_y
    return l


def camera(sc, loc, target, lens=32, fstop=None, focus=None):
    bpy.ops.object.camera_add(location=loc)
    cam = bpy.context.active_object
    bpy.ops.object.empty_add(location=target)
    t = bpy.context.active_object
    c = cam.constraints.new('TRACK_TO')
    c.target = t
    c.track_axis = 'TRACK_NEGATIVE_Z'
    c.up_axis = 'UP_Y'
    cam.data.lens = lens
    if fstop:
        cam.data.dof.use_dof = True
        cam.data.dof.aperture_fstop = fstop
        cam.data.dof.focus_distance = focus
    sc.camera = cam


def chair(m, x, y, z=0.0, face=1):
    """face=1: 등받이가 카메라 쪽(−y)에 — 앞을 보고 앉는 의자"""
    box(m, (0.46, 0.46, 0.06), (x, y, z + 0.46), bevel=0.02)
    box(m, (0.46, 0.06, 0.5), (x, y - face * 0.22, z + 0.74), bevel=0.02)
    for sx in (-0.2, 0.2):
        for sy in (-0.2, 0.2):
            cyl(pm('leg', (0.02, 0.02, 0.025), 0.4, 0.8), 0.015, 0.46, (x + sx, y + sy, z + 0.23), verts=8)


def _meta(name, elems, m, res=0.025):
    """메타볼(서로 녹아 붙는 공)로 매끈한 몸을 만들고 메시로 바꾼다. elems: (종류, 위치, 반지름, 크기 xyz, 회전 쿼터니언)"""
    from mathutils import Quaternion
    mb = bpy.data.metaballs.new(name)
    mb.resolution = res
    mb.render_resolution = res
    mb.threshold = 0.6
    for kind, co, r, size, rot in elems:
        el = mb.elements.new()
        el.type = kind
        el.co = co
        el.radius = r
        el.stiffness = 2.0
        if kind in ('ELLIPSOID', 'CAPSULE'):
            el.size_x, el.size_y, el.size_z = size
        if rot is not None:
            el.rotation = rot if isinstance(rot, Quaternion) else Quaternion(rot[0], rot[1])
    o = bpy.data.objects.new(name, mb)
    bpy.context.collection.objects.link(o)
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.convert(target='MESH')
    o = bpy.context.active_object
    o.data.materials.clear()
    o.data.materials.append(m)
    bpy.ops.object.shade_smooth()
    return o


JACKETS = [(0.03, 0.04, 0.09), (0.06, 0.06, 0.065), (0.32, 0.26, 0.18), (0.015, 0.015, 0.018), (0.2, 0.05, 0.05), (0.12, 0.16, 0.2)]
SKINS = [(0.62, 0.42, 0.3), (0.45, 0.28, 0.18), (0.25, 0.15, 0.09), (0.7, 0.52, 0.4)]
HAIRS = [(0.015, 0.012, 0.01), (0.09, 0.05, 0.025), (0.45, 0.33, 0.16), (0.35, 0.34, 0.33)]


def reporter(x, y, k, z0=0.0):
    """의자에 앉아 단상을 보는 기자 (카메라에는 등·뒤통수가 보인다). k로 옷·피부·머리·손에 든 것이 달라진다.
    앞(단상)은 +y. 좌석 윗면 z0+0.46. 몸통·어깨·든 팔은 메타볼로 한 덩어리, 머리는 매끈한 구"""
    import math as _m
    from mathutils import Vector
    jacket = pm('jacket%d' % (k % len(JACKETS)), JACKETS[k % len(JACKETS)], 0.75)
    skin = pm('skinR%d' % (k % len(SKINS)), SKINS[k % len(SKINS)], 0.55)
    hairc = pm('hairR%d' % ((k * 7 + 1) % len(HAIRS)), HAIRS[(k * 7 + 1) % len(HAIRS)], 0.7)
    lean = 0.03 * ((k % 3) - 1)
    hold = ('phone', 'pad', 'rec', 'none', 'phone', 'pad', 'none')[k % 7]
    Z = z0 + 0.46
    hx, hy, hz = x + lean * 1.2, y + 0.03, Z + 0.9
    body = [
        ('ELLIPSOID', (x, y + 0.02, Z + 0.14), 0.36, (1.0, 0.8, 0.55), None),
        ('ELLIPSOID', (x + lean, y, Z + 0.42), 0.37, (0.88, 0.55, 1.0), None),
        ('BALL', (x + lean - 0.17, y, Z + 0.6), 0.165, (1, 1, 1), None),
        ('BALL', (x + lean + 0.17, y, Z + 0.6), 0.165, (1, 1, 1), None),
        ('BALL', (x + lean, y + 0.01, Z + 0.7), 0.15, (1, 1, 1), None),
    ]
    hand = None
    if hold in ('phone', 'rec'):
        sx = 1 if hold == 'phone' else -1
        sh = Vector((x + lean + sx * 0.22, y + 0.02, Z + 0.6))
        hand = Vector((hx + sx * 0.17, hy + 0.3, hz + (0.08 if hold == 'phone' else -0.04)))
        mid = (sh + hand) / 2
        d = hand - sh
        rot = Vector((1, 0, 0)).rotation_difference(d.normalized())
        el = ('CAPSULE', tuple(mid), 0.12, (d.length / 2, 1, 1), rot)
        body.append(el)
    o = _meta('body%d_%d' % (int(x * 10), int(y * 10)), body, jacket)
    if hand is not None:
        # 메타볼 캡슐 회전은 _meta 밖에서: 팔만 따로 만든다
        pass
    cyl(skin, 0.05, 0.14, (x + lean, y + 0.02, Z + 0.76), verts=14)
    ball(skin, 0.112, (hx, hy, hz), scale=(0.86, 0.95, 1.1))
    style = k % 4
    if style != 3:
        ball(hairc, 0.118, (hx, hy - 0.012, hz + 0.03), scale=(0.88, 0.97, 1.02))
        if style == 1:
            ball(hairc, 0.055, (hx, hy - 0.12, hz - 0.01))
        if style == 2:
            ball(hairc, 0.11, (hx, hy - 0.05, hz - 0.13), scale=(0.95, 0.55, 1.2))
    if hand is not None:
        ball(skin, 0.045, tuple(hand), scale=(1, 0.8, 1.1))
        if hold == 'phone':
            box(pm('phoneBody', (0.01, 0.01, 0.012), 0.3), (0.075, 0.012, 0.15), (hand.x, hand.y + 0.03, hand.z + 0.07), rot=(_m.radians(-12), 0, 0))
            box(pm('phoneScr', (0.2, 0.3, 0.5), 0.2, emit=(0.6, 0.75, 1.0), strength=5), (0.066, 0.004, 0.135), (hand.x, hand.y + 0.023, hand.z + 0.07), rot=(_m.radians(-12), 0, 0))
        else:
            box(pm('rec', (0.02, 0.02, 0.025), 0.4), (0.05, 0.03, 0.14), (hand.x, hand.y + 0.03, hand.z + 0.06), rot=(_m.radians(-25), 0, 0))
    elif hold == 'pad':
        box(pm('pad', (0.85, 0.83, 0.75), 0.7), (0.22, 0.3, 0.01), (x, y + 0.36, Z + 0.34), rot=(_m.radians(-30), 0, 0))


def render(sc, name):
    sc.render.filepath = os.path.join(OUT, name)
    bpy.ops.render.render(write_still=True)
    print('wrote', sc.render.filepath)


def press():
    sc = reset()
    carpet = pm('carpet', (0.035, 0.04, 0.07), 0.95)
    wall = pm('wall', (0.05, 0.055, 0.085), 0.9)
    pa = pm('panelA', (0.07, 0.08, 0.13), 0.55)
    pb = pm('panelB', (0.11, 0.125, 0.2), 0.45)
    cloth = pm('cloth', (0.03, 0.035, 0.07), 0.8)
    edge = pm('edge', (0.5, 0.55, 0.7), 0.35)
    black = pm('black', (0.012, 0.012, 0.016), 0.5)
    metal = pm('metal', (0.55, 0.57, 0.6), 0.25, 1.0)
    glass = pm('bottle', (0.8, 0.9, 1.0), 0.05, 0, trans=1.0)
    white = pm('white', (0.85, 0.85, 0.85), 0.6)
    softbox = pm('softbox', (1, 1, 1), 0.5, emit=(1.0, 0.95, 0.88), strength=9)
    suit = pm('suit', (0.02, 0.022, 0.03), 0.8)
    # 방
    box(carpet, (14, 12, 0.1), (0, 0, -0.05))
    box(wall, (14, 0.2, 5), (0, 4.6, 2.5))
    box(wall, (0.2, 12, 5), (-7, 0, 2.5))
    box(wall, (0.2, 12, 5), (7, 0, 2.5))
    box(black, (14, 12, 0.1), (0, 0, 4.4))
    # 스폰서 보드: 0.6m 판을 두 색으로 엇갈려 (글자는 화면에서 얹는다)
    for ix in range(13):
        for iz in range(5):
            m = pa if (ix + iz) % 2 else pb
            box(m, (0.58, 0.05, 0.58), (-3.6 + ix * 0.6, 4.4, 0.75 + iz * 0.6), bevel=0.01)
    box(metal, (8.0, 0.08, 0.06), (0, 4.38, 3.78))
    box(metal, (8.0, 0.08, 0.06), (0, 4.38, 0.42))
    # 단상 + 긴 탁자
    box(pm('stage', (0.045, 0.05, 0.08), 0.7), (9, 2.6, 0.3), (0, 3.0, 0.15), bevel=0.02)
    box(cloth, (5.2, 0.9, 0.78), (0, 2.6, 0.69), bevel=0.01)
    box(edge, (5.24, 0.94, 0.03), (0, 2.6, 1.09), bevel=0.005)
    for x in (-1.5, 0.0, 1.5):
        chair(black, x, 3.35, 0.3, face=-1)
        # 마이크 2개씩
        for dx in (-0.14, 0.14):
            cyl(black, 0.05, 0.02, (x + dx, 2.42, 1.12), verts=16)
            cyl(metal, 0.008, 0.26, (x + dx, 2.42 + 0.04, 1.24), rot=(math.radians(-18), 0, 0), verts=8)
            ball(black, 0.032, (x + dx, 2.42 + 0.08, 1.38), scale=(1, 1, 1.5))
        cyl(glass, 0.033, 0.2, (x + 0.42, 2.5, 1.21), verts=16)
        cyl(white, 0.034, 0.02, (x + 0.42, 2.5, 1.32), verts=16)
        box(white, (0.3, 0.02, 0.1), (x - 0.45, 2.24, 1.16), rot=(math.radians(-15), 0, 0))
    # 조명 스탠드(소프트박스)
    for sx in (-1, 1):
        cyl(black, 0.02, 2.6, (sx * 4.6, 1.2, 1.3), verts=8)
        box(black, (1.0, 0.3, 1.0), (sx * 4.6, 1.2, 2.7), rot=(math.radians(-20), 0, sx * math.radians(35)), bevel=0.03)
        box(softbox, (0.9, 0.02, 0.9), (sx * 4.6 - sx * 0.09, 1.33, 2.65), rot=(math.radians(-20), 0, sx * math.radians(35)))
        area((sx * 4.4, 1.5, 2.6), (math.radians(62), 0, sx * math.radians(35)), 0.9, 420, (1.0, 0.93, 0.85))
    # 기자석: 의자 등받이와 사람 실루엣 (앞줄은 초점 밖)
    for row, y in enumerate((-1.2, -2.4, -3.6)):
        for i in range(8):
            x = -3.85 + i * 1.1 + (0.4 if row % 2 else 0)
            chair(black, x, y, 0, face=1)
            if row < 2 and (i + row) % 4 != 0 or row == 2 and i in (0, 7):
                reporter(x, y, i * 3 + row * 5)
    # 방송 카메라 2대
    for sx in (-1, 1):
        x = sx * 3.2
        for k in range(3):
            a = k * 2.094
            cyl(black, 0.015, 1.5, (x + 0.25 * math.cos(a), -4.6 + 0.25 * math.sin(a), 0.72), rot=(0.33 * math.sin(a), -0.33 * math.cos(a), 0), verts=8)
        box(black, (0.22, 0.5, 0.26), (x, -4.55, 1.56), bevel=0.02)
        cyl(black, 0.07, 0.22, (x, -4.25, 1.56), rot=(math.pi / 2, 0, 0), verts=16)
    # 빛: 위 키라이트(따뜻) + 뒤 벽 워시(차가운) + 약한 채움
    area((0, 1.2, 4.2), (math.radians(35), 0, 0), 4, 420, (1.0, 0.94, 0.86), size_y=0.8)
    area((0, 3.6, 4.2), (math.radians(-12), 0, 0), 7, 80, (0.55, 0.65, 1.0), size_y=0.4)
    area((-6.5, 0, 2.5), (0, math.radians(-90), 0), 2, 40, (0.4, 0.5, 1.0))
    area((6.5, 0, 2.5), (0, math.radians(90), 0), 2, 40, (0.4, 0.5, 1.0))
    camera(sc, (0.0, -5.3, 1.62), (0, 2.6, 1.5), lens=28, fstop=1.4, focus=7.9)
    render(sc, 'press.webp')


def office():
    sc = reset()
    floor = pm('floor', (0.09, 0.06, 0.04), 0.45)
    wall = pm('wall', (0.07, 0.075, 0.1), 0.9)
    wood = pm('wood', (0.16, 0.09, 0.05), 0.4)
    dark = pm('dark', (0.015, 0.015, 0.02), 0.5)
    leather = pm('leather', (0.03, 0.025, 0.025), 0.4)
    metal = pm('metal', (0.6, 0.6, 0.62), 0.25, 1.0)
    rug = pm('rug', (0.06, 0.07, 0.13), 1.0)
    white = pm('white', (0.8, 0.8, 0.78), 0.5)
    green = pm('green', (0.05, 0.22, 0.09), 0.7)
    screen = pm('screen', (0.05, 0.1, 0.2), 0.3, emit=(0.12, 0.3, 0.7), strength=0.9)
    lamp = pm('lamp', (1, 0.8, 0.5), 0.5, emit=(1.0, 0.72, 0.4), strength=30)
    sky = pm('sky', (0.2, 0.3, 0.6), 1, emit=(0.07, 0.12, 0.34), strength=1.4)
    cityl = pm('cityl', (1, 0.8, 0.5), 1, emit=(1.0, 0.8, 0.5), strength=14)
    gold = pm('gold', (0.9, 0.65, 0.2), 0.25, 1.0)
    # 방 (폭 7 · 깊이 6 · 높이 3)
    box(floor, (7, 6, 0.1), (0, 0, -0.05))
    box(wall, (7, 6, 0.1), (0, 0, 3.05))
    box(wall, (0.15, 6, 3), (-3.5, 0, 1.5))
    box(wall, (0.15, 6, 3), (3.5, 0, 1.5))
    # 뒤 벽: 큰 창 (가운데) — 창밖은 해 질 녘 하늘과 경기장 조명 불빛
    box(wall, (7, 0.15, 0.7), (0, 3, 0.35))
    box(wall, (7, 0.15, 0.4), (0, 3, 2.8))
    box(wall, (1.2, 0.15, 1.9), (-2.9, 3, 1.65))
    box(wall, (1.2, 0.15, 1.9), (2.9, 3, 1.65))
    box(sky, (9, 0.05, 2.2), (0, 5.5, 2.75))
    box(pm('dusk2', (0.3, 0.2, 0.4), 1, emit=(0.3, 0.2, 0.42), strength=0.9), (9, 0.05, 0.3), (0, 5.5, 1.5))
    box(pm('dusk1', (0.5, 0.25, 0.3), 1, emit=(0.62, 0.28, 0.3), strength=0.9), (9, 0.05, 0.3), (0, 5.5, 1.2))
    box(pm('dusk', (0.6, 0.3, 0.2), 1, emit=(0.95, 0.45, 0.2), strength=1.0), (9, 0.05, 0.5), (0, 5.5, 0.82))
    for i in range(46):
        x = -4.2 + (i * 0.37) % 8.4
        z = 0.75 + ((i * 53) % 17) * 0.035
        box(cityl, (0.03, 0.02, 0.022), (x, 5.4, z))
    box(dark, (9, 0.06, 0.75), (0, 5.42, 0.38))  # 멀리 스탠드 실루엣
    for x in (-1.15, 0.0, 1.15):
        box(dark, (0.05, 0.1, 1.9), (x, 3, 1.65))
    box(dark, (4.6, 0.1, 0.05), (0, 3, 1.65))
    # 책상 + 감독 의자 + 모니터 + 스탠드 조명
    box(wood, (2.2, 0.95, 0.06), (0, 1.45, 0.76), bevel=0.015)
    box(wood, (2.1, 0.06, 0.7), (0, 1.02, 0.38))
    for sx in (-1, 1):
        box(wood, (0.06, 0.85, 0.74), (sx * 1.04, 1.45, 0.37))
    box(leather, (0.62, 0.6, 0.12), (0, 2.25, 0.5), bevel=0.05)
    box(leather, (0.62, 0.12, 0.95), (0, 2.52, 0.98), bevel=0.05)
    cyl(metal, 0.03, 0.44, (0, 2.3, 0.22), verts=12)
    box(dark, (0.62, 0.04, 0.38), (0.55, 1.6, 1.08), rot=(math.radians(-8), 0, math.radians(-18)))
    box(screen, (0.58, 0.01, 0.34), (0.555, 1.578, 1.08), rot=(math.radians(-8), 0, math.radians(-18)))
    cyl(dark, 0.02, 0.2, (0.55, 1.62, 0.89), verts=8)
    cyl(dark, 0.1, 0.02, (0.55, 1.62, 0.8), verts=16)
    cyl(metal, 0.012, 0.45, (-0.8, 1.6, 1.01), verts=8)
    cyl(dark, 0.1, 0.16, (-0.8, 1.56, 1.26), verts=20, r2=0.05)
    ball(lamp, 0.035, (-0.8, 1.56, 1.2))
    box(white, (0.3, 0.42, 0.01), (-0.2, 1.35, 0.795), rot=(0, 0, 0.2))
    box(white, (0.3, 0.42, 0.01), (0.05, 1.3, 0.797), rot=(0, 0, -0.1))
    cyl(white, 0.04, 0.09, (0.95, 1.2, 0.83), verts=16)
    # 손님 의자 두 개 (등이 카메라 쪽)
    for x in (-0.65, 0.65):
        box(leather, (0.56, 0.54, 0.1), (x, 0.25, 0.46), bevel=0.04)
        box(leather, (0.56, 0.1, 0.55), (x, -0.02, 0.76), bevel=0.04)
        for sx in (-0.24, 0.24):
            for sy in (0.02, 0.48):
                cyl(metal, 0.015, 0.42, (x + sx, sy, 0.21), verts=8)
    box(rug, (3.4, 2.6, 0.015), (0, 0.9, 0.008))
    # 왼쪽 벽: 전술판 (잔디색 판에 흰 선)
    # 뒤 벽 왼쪽: 전술판 (잔디색 판에 흰 선과 자석)
    box(dark, (0.95, 0.04, 1.3), (-2.9, 2.9, 1.65))
    box(green, (0.87, 0.02, 1.22), (-2.9, 2.875, 1.65))
    for (x, z, sx, sz) in ((-2.9, 1.65, 0.8, 0.008), (-2.9, 2.22, 0.8, 0.008), (-2.9, 1.08, 0.8, 0.008), (-3.3, 1.65, 0.008, 1.15), (-2.5, 1.65, 0.008, 1.15), (-2.9, 2.08, 0.4, 0.008), (-2.9, 1.22, 0.4, 0.008)):
        box(white, (sx, 0.005, sz), (x, 2.862, z))
    for k, (x, z) in enumerate(((-2.9, 1.2), (-3.1, 1.42), (-2.7, 1.42), (-3.2, 1.7), (-2.9, 1.62), (-2.6, 1.7), (-3.05, 1.95), (-2.75, 1.95))):
        cyl(pm('mag%d' % (k % 2), ((0.8, 0.1, 0.1), (0.1, 0.25, 0.8))[k % 2], 0.4), 0.028, 0.012, (x, 2.855, z), rot=(math.pi / 2, 0, 0), verts=16)
    # 오른쪽 벽: 책장 + 트로피 몇 개
    # 뒤 벽 오른쪽: 선반 세 단 — 책과 작은 트로피
    for z in (1.05, 1.55, 2.05):
        box(wood, (0.95, 0.28, 0.04), (2.9, 2.78, z))
    for i in range(16):
        z = (1.07, 1.57)[i % 2]
        x = 2.5 + (i // 2) * 0.095
        h = 0.24 + ((i * 7) % 5) * 0.025
        c = ((0.3, 0.08, 0.06), (0.06, 0.12, 0.3), (0.5, 0.45, 0.35), (0.08, 0.25, 0.14))[i % 4]
        box(pm('book%d' % (i % 4), c, 0.7), (0.07, 0.2, h), (x, 2.78, z + h / 2))
    for x in (2.62, 2.9, 3.18):
        cyl(gold, 0.05, 0.03, (x, 2.76, 2.085), verts=16)
        cyl(gold, 0.012, 0.1, (x, 2.76, 2.15), verts=8)
        cyl(gold, 0.028, 0.15, (x, 2.76, 2.27), verts=16, r2=0.075)
    area((2.9, 2.3, 2.75), (math.radians(-40), 0, 0), 0.5, 25, (1.0, 0.85, 0.6))
    area((-2.9, 2.3, 2.75), (math.radians(-40), 0, 0), 0.5, 20, (1.0, 0.95, 0.9))
    # 빛: 창밖 푸른 빛 + 스탠드의 따뜻한 빛 + 천장 약한 채움
    area((0, 2.7, 1.7), (math.radians(90), 0, 0), 3.5, 90, (0.45, 0.6, 1.0), size_y=1.8)
    area((0, 0.6, 2.9), (0, 0, 0), 2.0, 70, (1.0, 0.84, 0.66))
    area((-0.8, 1.5, 1.15), (0, 0, 0), 0.25, 30, (1.0, 0.7, 0.4))
    area((-2.0, -2.4, 2.2), (math.radians(60), 0, math.radians(-30)), 2, 40, (1.0, 0.8, 0.6))
    camera(sc, (0.0, -2.75, 1.5), (0, 1.6, 1.12), lens=24, fstop=4.0, focus=4.2)
    render(sc, 'office.webp')


if WHICH in ('all', 'press'):
    press()
if WHICH in ('all', 'office'):
    office()
print('done')
