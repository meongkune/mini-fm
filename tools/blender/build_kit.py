# 유니폼 아이콘용 셔츠 음영 그림을 Blender(Cycles)로 렌더한다 (화면 없이 실행).
#   blender.exe -b --factory-startup -P tools/blender/build_kit.py
# 결과: frontend/public/scenes/kit-shade.png (256×256, 투명 배경, 흰 셔츠의 음영)
# 게임(Badges.jsx의 Kit)은 이 그림의 알파를 마스크로 구단 색을 칠하고, 그림을 곱하기로 얹어 주름·입체감을 낸다.
# 윤곽은 Kit SVG(viewBox 32×32)의 path와 같은 좌표라 바로 갈아 끼울 수 있다.
import math
import os
import bpy
import bmesh

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'frontend', 'public', 'scenes')
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.samples = 64
sc.cycles.use_denoising = True
sc.render.resolution_x = sc.render.resolution_y = 256
sc.render.film_transparent = True
sc.render.image_settings.file_format = 'PNG'
sc.render.image_settings.color_mode = 'RGBA'
sc.view_settings.view_transform = 'Standard'
sc.view_settings.exposure = 0.55
w = bpy.data.worlds.new('w')
w.use_nodes = True
w.node_tree.nodes['Background'].inputs[1].default_value = 0.35
sc.world = w

# Kit SVG path (y는 아래로 증가) → Blender (x, 32−y)
svg = [(11, 3), (6, 5), (1, 11), (5, 15), (8, 12.5), (8, 29), (24, 29), (24, 12.5), (27, 15), (31, 11), (26, 5), (21, 3)]
neck = [(21 - 10 * t, 3 + 8 * t * (1 - t)) for t in [i / 8 for i in range(1, 8)]]  # Q16 7 곡선 (2차 베지어, 제어점 y 7 → 최대 깊이 4)
pts = [(x, 32 - y) for (x, y) in svg + neck]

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
o.location.z = -0.8
b = o.modifiers.new('bevel', 'BEVEL')
b.width = 0.75
b.segments = 5
b.limit_method = 'ANGLE'
rm = o.modifiers.new('remesh', 'REMESH')
rm.mode = 'SMOOTH'
rm.octree_depth = 7
sm = o.modifiers.new('smooth', 'SMOOTH')
sm.iterations = 4
# 천 주름: 부드러운 구름 결로 살짝 울퉁불퉁
tex = bpy.data.textures.new('folds', 'CLOUDS')
tex.noise_scale = 10.0
d = o.modifiers.new('disp', 'DISPLACE')
d.texture = tex
d.strength = 0.5
d.direction = 'Z'
bpy.ops.object.shade_smooth()

m = bpy.data.materials.new('cloth')
m.use_nodes = True
pb = m.node_tree.nodes['Principled BSDF']
pb.inputs['Base Color'].default_value = (0.92, 0.92, 0.92, 1)
pb.inputs['Roughness'].default_value = 0.75
pb.inputs['Sheen Weight'].default_value = 0.4
me.materials.append(m)

# 깃: 목둘레를 따라 도톰한 띠 (음영만 — 색은 화면이 정한다)
bpy.ops.curve.primitive_bezier_curve_add()
cu = bpy.context.active_object
cu.data.splines.clear()
sp = cu.data.splines.new('POLY')
collar = [(11, 3)] + [(21 - 10 * t, 3 + 8 * t * (1 - t)) for t in [i / 10 for i in range(10, -1, -1)]]
sp.points.add(len(collar) - 1)
for i, (x, y) in enumerate(collar):
    sp.points[i].co = (x, 32 - y, 0.95, 1)
cu.data.bevel_depth = 0.45
cu.data.bevel_resolution = 4
cu.data.materials.append(m)

# 빛: 왼쪽 위 키 + 오른쪽 아래 약한 채움
for loc, power, size in (((-20, 44, 16), 16000, 12), ((44, -6, 22), 2200, 20)):
    bpy.ops.object.light_add(type='AREA', location=loc)
    L = bpy.context.active_object
    L.data.energy = power
    L.data.size = size
    c = L.constraints.new('TRACK_TO')
    bpy.ops.object.empty_add(location=(16, 16, 0))
    c.target = bpy.context.active_object
    c.track_axis = 'TRACK_NEGATIVE_Z'
    c.up_axis = 'UP_Y'

bpy.ops.object.camera_add(location=(16, 16, 50))
cam = bpy.context.active_object
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 32
sc.camera = cam
sc.render.filepath = os.path.join(OUT, 'kit-shade.png')
bpy.ops.render.render(write_still=True)
print('wrote', sc.render.filepath)
